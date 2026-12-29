import express from 'express';
import dotenv from 'dotenv';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MAX_FETCH_BYTES = 2_000_000;
const MAX_REDIRECTS = 5;
const FETCH_TIMEOUT_MS = 10_000;

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// --- SSRF-Safe URL Validation ---
function isPrivateOrReservedIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (version === 6) {
    const normalized = ip.toLowerCase();
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
    if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) return true;
    if (normalized.startsWith('ff')) return true;
    if (normalized.startsWith('::ffff:')) {
      const mapped = normalized.slice(7);
      if (net.isIP(mapped) === 4) {
        return isPrivateOrReservedIp(mapped);
      }
    }
    return false;
  }
  return true;
}

async function assertPublicHttpUrl(rawUrl: string): Promise<URL> {
  let candidate = rawUrl.trim();
  if (!candidate) {
    throw new Error('Please enter a webpage URL.');
  }
  if (!candidate.includes('://')) {
    candidate = `https://${candidate}`;
  }
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('Please enter a valid web address (e.g. developer.mozilla.org).');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https addresses are supported.');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new Error('Local or private network addresses cannot be scanned.');
  }
  if (net.isIP(hostname) !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error('Private or reserved IP addresses cannot be scanned.');
    }
  } else {
    let records: Array<{ address: string }>;
    try {
      records = await dns.lookup(hostname, { all: true });
    } catch {
      throw new Error(`Could not resolve domain "${hostname}".`);
    }
    if (!records.length || records.some((r) => isPrivateOrReservedIp(r.address))) {
      throw new Error('Target domain resolves to a restricted network address.');
    }
  }
  return parsed;
}

async function fetchHtmlSafely(startUrl: string): Promise<{ html: string; finalUrl: string }> {
  let currentUrl = await assertPublicHttpUrl(startUrl);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await fetch(currentUrl.toString(), {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': 'LinkSphere/1.0 (+https://linksphere.app)',
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        throw new Error('Redirect response was missing a destination URL.');
      }
      const nextUrl = new URL(location, currentUrl).toString();
      currentUrl = await assertPublicHttpUrl(nextUrl);
      continue;
    }

    if (!response.ok) {
      throw new Error(`The website responded with HTTP ${response.status}.`);
    }

    const contentType = response.headers.get('content-type') || '';
    if (contentType && !contentType.includes('html') && !contentType.includes('xml') && !contentType.includes('text/')) {
      throw new Error('That address did not return an HTML webpage.');
    }

    const reader = response.body?.getReader();
    if (!reader) {
      return { html: '', finalUrl: currentUrl.toString() };
    }

    const chunks: Uint8Array[] = [];
    let total = 0;
    while (total < MAX_FETCH_BYTES) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      const slice = value.byteLength + total > MAX_FETCH_BYTES
        ? value.slice(0, MAX_FETCH_BYTES - total)
        : value;
      chunks.push(slice);
      total += slice.byteLength;
      if (total >= MAX_FETCH_BYTES) {
        await reader.cancel();
        break;
      }
    }

    const combined = Buffer.concat(chunks);
    const charsetMatch = contentType.match(/charset=([^\s;]+)/i);
    let html: string;
    try {
      const decoder = new TextDecoder(charsetMatch?.[1] || 'utf-8');
      html = decoder.decode(combined);
    } catch {
      html = combined.toString('utf-8');
    }
    return { html, finalUrl: currentUrl.toString() };
  }
  throw new Error('Too many redirects while loading that page.');
}

function decodeBasicEntities(value: string): string {
  return value
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripTags(value: string): string {
  return decodeBasicEntities(value.replace(/<[^>]+>/g, ' '));
}

function extractPageMetadataAndLinks(html: string, baseUrl: string) {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const pageTitle = titleMatch ? stripTags(titleMatch[1]).slice(0, 180) : '';

  const descMatch = html.match(
    /<meta[^>]+name=["']description["'][^>]+content=["']([\s\S]*?)["']/i,
  ) || html.match(
    /<meta[^>]+content=["']([\s\S]*?)["'][^>]+name=["']description["']/i,
  );
  const pageDescription = descMatch ? decodeBasicEntities(descMatch[1]).slice(0, 320) : '';

  // Faithful port of linksphere_5f52c808.py LinkParser + extract_links + group_by_site
  const seen = new Map<string, string>();
  const anchorRegex = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = anchorRegex.exec(html)) !== null && seen.size < 400) {
    const attrs = match[1] || '';
    const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i);
    const rawHref = (hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? '').trim();
    if (!rawHref) continue;

    try {
      const resolved = new URL(decodeBasicEntities(rawHref), baseUrl);
      if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') continue;
      resolved.hash = '';
      const cleanUrl = resolved.toString();
      if (!seen.has(cleanUrl)) {
        const text = stripTags(match[2] || '').slice(0, 140);
        seen.set(cleanUrl, text);
      }
    } catch {
      continue;
    }
  }

  const groupMap = new Map<string, Array<{ url: string; label: string }>>();
  for (const [url, label] of seen.entries()) {
    const domain = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    if (!groupMap.has(domain)) {
      groupMap.set(domain, []);
    }
    groupMap.get(domain)!.push({ url, label });
  }

  const siteGroups = Array.from(groupMap.keys())
    .sort((a, b) => a.localeCompare(b))
    .map((domain) => ({
      domain,
      links: groupMap.get(domain)!.sort((a, b) => a.url.localeCompare(b.url)),
    }));

  return {
    pageTitle,
    pageDescription,
    totalLinks: seen.size,
    siteGroups,
  };
}

function extractCitations(interaction: any): Array<{ url: string; title?: string }> {
  const seen = new Set<string>();
  const citations: Array<{ url: string; title?: string }> = [];
  for (const step of interaction.steps ?? []) {
    if (step.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block.type === 'text') {
          for (const ann of block.annotations ?? []) {
            if (ann.type === 'url_citation' && typeof ann.url === 'string' && /^https?:\/\//i.test(ann.url)) {
              if (!seen.has(ann.url)) {
                seen.add(ann.url);
                citations.push({
                  url: ann.url,
                  title: typeof ann.title === 'string' ? ann.title : undefined,
                });
              }
            }
          }
        }
      }
    }
  }
  return citations.slice(0, 12);
}

function extractThoughtSummary(interaction: any): string {
  const parts: string[] = [];
  for (const step of interaction.steps ?? []) {
    if (step.type === 'thought' && Array.isArray(step.summary)) {
      const text = step.summary
        .filter((c: any) => c.type === 'text' && typeof c.text === 'string')
        .map((c: any) => c.text)
        .join('');
      if (text) parts.push(text);
    }
  }
  return parts.join('\n').trim().slice(0, 4000);
}

function getPersonaInstruction(persona: string, contextLink?: { title?: string; url?: string; domain?: string; description?: string }): string {
  const baseRoles: Record<string, string> = {
    curator:
      'You are LinkSphere Research Curator. Help users discover high-signal websites, organize topics into clear collections, and connect related concepts across their saved links. Be crisp, thoughtful, and structured.',
    analyst:
      'You are LinkSphere Technical Analyst. Provide deep, rigorous breakdowns of websites, engineering topics, trade-offs, and research questions. Use clear prose and scannable bullet points.',
    summarizer:
      'You are LinkSphere Quick Summarizer. Deliver ultra-concise, direct answers and key takeaways with zero fluff. Keep responses brief and easy to scan.',
  };
  let instruction = baseRoles[persona] || baseRoles.curator;
  if (contextLink?.url) {
    instruction += `\n\nThe user is currently viewing this saved link:\n- Title: ${String(contextLink.title || '').slice(0, 200)}\n- Domain: ${String(contextLink.domain || '').slice(0, 120)}\n- URL: ${String(contextLink.url || '').slice(0, 600)}\n- Description: ${String(contextLink.description || '').slice(0, 500)}`;
  }
  return instruction;
}

function handleGeminiError(res: express.Response, err: unknown) {
  const message = err instanceof Error ? err.message : 'Unexpected Gemini API error.';
  console.error('Gemini API error:', message);
  if (message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID') || message.includes('API key')) {
    return res.status(401).json({
      error: 'Please check your GEMINI_API_KEY in Settings > Secrets.',
    });
  }
  if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
    return res.status(429).json({
      error: 'Rate limit reached on the free Gemini tier. Please wait a moment and try again.',
    });
  }
  return res.status(502).json({ error: message });
}

const app = express();
app.use(express.json({ limit: '1mb' }));

// --- API: Collect & Group Links ---
app.post('/api/collect', async (req, res) => {
  try {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl || rawUrl.length > 1000) {
      return res.status(400).json({ error: 'Please provide a valid URL under 1000 characters.' });
    }
    const { html, finalUrl } = await fetchHtmlSafely(rawUrl);
    const extracted = extractPageMetadataAndLinks(html, finalUrl);
    return res.json({
      sourceUrl: rawUrl,
      finalUrl,
      ...extracted,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Could not scan that webpage.';
    return res.status(400).json({ error: message });
  }
});

// --- API: Multi-Turn Gemini Chat ---
app.post('/api/gemini/chat', async (req, res) => {
  try {
    const rawMessages = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const persona = typeof req.body?.persona === 'string' ? req.body.persona : 'curator';
    const mode = req.body?.mode === 'fast' || req.body?.mode === 'search' || req.body?.mode === 'thinking'
      ? req.body.mode
      : 'search';
    const contextLink = req.body?.contextLink && typeof req.body.contextLink === 'object'
      ? req.body.contextLink
      : undefined;

    const cleanMessages: Array<{ role: 'user' | 'assistant'; text: string }> = rawMessages
      .filter((m: any) => (m?.role === 'user' || m?.role === 'assistant') && typeof m?.text === 'string' && m.text.trim())
      .slice(-16)
      .map((m: any) => ({
        role: m.role as 'user' | 'assistant',
        text: m.text.trim().slice(0, 6000),
      }));

    if (cleanMessages.length === 0) {
      return res.status(400).json({ error: 'Please enter a message.' });
    }

    const model = mode === 'fast' ? 'gemini-3.5-flash-lite' : 'gemini-helium';
    const systemInstruction = getPersonaInstruction(persona, contextLink);

    const inputSteps = cleanMessages.length === 1
      ? cleanMessages[0].text
      : cleanMessages.map((m) =>
          m.role === 'user'
            ? { type: 'user_input' as const, content: [{ type: 'text' as const, text: m.text }] }
            : { type: 'model_output' as const, content: [{ type: 'text' as const, text: m.text }] },
        );

    const params: any = {
      model,
      input: inputSteps,
      system_instruction: systemInstruction,
      store: false,
    };

    if (mode === 'search') {
      params.tools = [{ type: 'google_search' }];
    } else if (mode === 'thinking') {
      params.generation_config = { thinking_level: 'high' };
    }

    const interaction = await ai.interactions.create(params);
    const text = interaction.output_text?.trim() || 'No response text was returned.';
    const thoughtSummary = mode === 'thinking' ? extractThoughtSummary(interaction) : '';
    const citations = mode === 'search' ? extractCitations(interaction) : [];

    return res.json({
      text,
      thoughtSummary,
      citations,
      modelUsed: model,
    });
  } catch (err) {
    return handleGeminiError(res, err);
  }
});

// --- API: Inline Link Detail Analysis ---
app.post('/api/gemini/analyze', async (req, res) => {
  try {
    const url = typeof req.body?.url === 'string' ? req.body.url.trim().slice(0, 1200) : '';
    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 240) : '';
    const domain = typeof req.body?.domain === 'string' ? req.body.domain.trim().slice(0, 200) : '';
    const description = typeof req.body?.description === 'string' ? req.body.description.trim().slice(0, 800) : '';
    const mode = req.body?.mode === 'fast' || req.body?.mode === 'search' || req.body?.mode === 'thinking'
      ? req.body.mode
      : 'fast';
    const customPrompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim().slice(0, 1000) : '';

    if (!url || !/^https?:\/\//i.test(url)) {
      return res.status(400).json({ error: 'Valid http/https link URL is required.' });
    }

    const linkContext = `Title: ${title}\nDomain: ${domain}\nURL: ${url}\nDescription: ${description}`;

    if (mode === 'fast') {
      const interaction = await ai.interactions.create({
        model: 'gemini-3.5-flash-lite',
        input: `Summarize this saved web resource quickly and propose concise tags.\n\n${linkContext}`,
        system_instruction: 'Return crisp JSON matching the schema. Summary should be 2-3 clear sentences. Takeaways should be 3 short bullets. Tags should be 3-5 short topic words (1-2 words each).',
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
              takeaways: { type: 'array', items: { type: 'string' } },
              suggestedTags: { type: 'array', items: { type: 'string' } },
            },
            required: ['summary', 'takeaways', 'suggestedTags'],
          },
        },
      });
      const raw = interaction.output_text?.trim() || '{}';
      const parsed = JSON.parse(raw);
      return res.json({
        mode: 'fast',
        modelUsed: 'gemini-3.5-flash-lite',
        summary: typeof parsed.summary === 'string' ? parsed.summary : '',
        takeaways: Array.isArray(parsed.takeaways) ? parsed.takeaways.slice(0, 5) : [],
        suggestedTags: Array.isArray(parsed.suggestedTags) ? parsed.suggestedTags.slice(0, 6) : [],
      });
    }

    if (mode === 'search') {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        input: customPrompt || `Search the web for the latest context, notable updates, and closely related resources for "${title || domain}" (${url}). Summarize concisely and highlight why it matters today.`,
        system_instruction: 'You are LinkSphere Web Researcher. Provide up-to-date grounded context with concise, scannable sections and rely on real web search results.',
        tools: [{ type: 'google_search' }],
        store: false,
      });
      return res.json({
        mode: 'search',
        modelUsed: 'gemini-helium',
        text: interaction.output_text?.trim() || '',
        citations: extractCitations(interaction),
      });
    }

    // mode === 'thinking' (high thinking depth on gemini-helium, no max_output_tokens)
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: customPrompt || `Analyze this web resource deeply:\n\n${linkContext}\n\nBreak down: (1) core mental model or thesis, (2) practical applications for researchers/builders, (3) limitations or counter-perspectives, and (4) three sharp follow-up questions worth exploring.`,
      system_instruction: 'You are LinkSphere Deep Analyst. Think rigorously and write a crisp, high-signal analysis without filler.',
      generation_config: { thinking_level: 'high' },
      store: false,
    });
    return res.json({
      mode: 'thinking',
      modelUsed: 'gemini-helium',
      text: interaction.output_text?.trim() || '',
      thoughtSummary: extractThoughtSummary(interaction),
    });
  } catch (err) {
    return handleGeminiError(res, err);
  }
});

// --- API: Live Discover Search Grounding ---
app.post('/api/gemini/discover', async (req, res) => {
  try {
    const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim().slice(0, 200) : '';
    if (!topic) {
      return res.status(400).json({ error: 'Please enter a topic to explore.' });
    }
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: `Find notable, authoritative websites, recent guides, and high-signal resources about: ${topic}. Write a concise 3-4 sentence overview of what is worth exploring right now.`,
      system_instruction: 'You are LinkSphere Discover Editor. Use Google Search to ground every claim and cite authoritative web pages.',
      tools: [{ type: 'google_search' }],
      store: false,
    });
    return res.json({
      topic,
      overview: interaction.output_text?.trim() || '',
      sources: extractCitations(interaction),
      modelUsed: 'gemini-helium',
    });
  } catch (err) {
    return handleGeminiError(res, err);
  }
});

// --- Read-Only 1,000,000 Site Directory Index ---
const TOP_1M_CSV_PATH = path.resolve(__dirname, 'public/assets/aistudio/top-1m_f77ad8b1.csv');
interface DirectoryIndex {
  domains: string[];
  totalSites: number;
  topTlds: Array<{ tld: string; count: number }>;
}
let cachedDirectory: DirectoryIndex | null = null;

function loadDirectoryIndex(): DirectoryIndex {
  if (cachedDirectory) return cachedDirectory;
  if (!fs.existsSync(TOP_1M_CSV_PATH)) {
    throw new Error('Top websites index file is missing.');
  }
  const raw = fs.readFileSync(TOP_1M_CSV_PATH, 'utf-8');
  const lines = raw.split(/\r?\n/);
  const domains: string[] = [];
  const tldCounts = new Map<string, number>();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const commaIdx = line.indexOf(',');
    const domain = (commaIdx >= 0 ? line.slice(commaIdx + 1) : line).trim().toLowerCase();
    if (!domain) continue;
    domains.push(domain);
    const dotIdx = domain.lastIndexOf('.');
    if (dotIdx > 0 && dotIdx < domain.length - 1) {
      const tld = domain.slice(dotIdx + 1);
      tldCounts.set(tld, (tldCounts.get(tld) || 0) + 1);
    }
  }

  const topTlds = Array.from(tldCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([tld, count]) => ({ tld, count }));

  cachedDirectory = {
    domains,
    totalSites: domains.length,
    topTlds,
  };
  return cachedDirectory;
}

function toDirectoryEntry(rank: number, domain: string) {
  return {
    rank,
    domain,
    url: `https://${domain}`,
    tld: domain.includes('.') ? domain.slice(domain.lastIndexOf('.') + 1) : '',
  };
}

app.get('/api/directory/stats', (_req, res) => {
  try {
    const idx = loadDirectoryIndex();
    return res.json({
      totalSites: idx.totalSites,
      topTlds: idx.topTlds,
    });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to load directory stats.' });
  }
});

app.get('/api/directory/random', (req, res) => {
  try {
    const idx = loadDirectoryIndex();
    const count = Math.min(48, Math.max(1, Number(req.query.count) || 12));
    const maxRank = Math.min(idx.totalSites, Math.max(count, Number(req.query.maxRank) || idx.totalSites));
    const picked = new Set<number>();
    const items = [];
    while (items.length < count && picked.size < maxRank) {
      const rankIdx = Math.floor(Math.random() * maxRank);
      if (picked.has(rankIdx)) continue;
      picked.add(rankIdx);
      items.push(toDirectoryEntry(rankIdx + 1, idx.domains[rankIdx]));
    }
    items.sort((a, b) => a.rank - b.rank);
    return res.json({ totalSites: idx.totalSites, items });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to sample directory.' });
  }
});

app.get('/api/directory', (req, res) => {
  try {
    const idx = loadDirectoryIndex();
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase().slice(0, 100) : '';
    const tld = typeof req.query.tld === 'string' ? req.query.tld.trim().toLowerCase().replace(/^\./, '').slice(0, 24) : '';
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 36));
    const page = Math.max(1, Math.floor(Number(req.query.page) || 1));
    const minRank = Math.max(1, Math.floor(Number(req.query.minRank) || 1));
    const maxRank = Math.min(idx.totalSites, Math.max(minRank, Math.floor(Number(req.query.maxRank) || idx.totalSites)));

    const startIdx = minRank - 1;
    const endIdx = maxRank; // exclusive

    // Fast path when no search/TLD filter is active
    if (!q && !tld) {
      const totalMatches = Math.max(0, endIdx - startIdx);
      const offset = startIdx + (page - 1) * limit;
      const items = [];
      for (let i = offset; i < Math.min(endIdx, offset + limit); i++) {
        items.push(toDirectoryEntry(i + 1, idx.domains[i]));
      }
      return res.json({
        totalSites: idx.totalSites,
        totalMatches,
        page,
        limit,
        items,
      });
    }

    const tldSuffix = tld ? `.${tld}` : '';
    const skip = (page - 1) * limit;
    let totalMatches = 0;
    const items = [];

    for (let i = startIdx; i < endIdx; i++) {
      const domain = idx.domains[i];
      if (tldSuffix && !domain.endsWith(tldSuffix)) continue;
      if (q && !domain.includes(q)) continue;
      if (totalMatches >= skip && items.length < limit) {
        items.push(toDirectoryEntry(i + 1, domain));
      }
      totalMatches++;
    }

    return res.json({
      totalSites: idx.totalSites,
      totalMatches,
      page,
      limit,
      items,
    });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to search directory.' });
  }
});

// --- Vite / Static Serving ---
async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`LinkSphere server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
