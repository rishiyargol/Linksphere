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
  if (parsed.username || parsed.password) {
    throw new Error('URLs containing embedded credentials are not supported.');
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

function isSafeHttpUrlServer(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function redactSecrets(text: string): string {
  return text
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, '[REDACTED_KEY]')
    .replace(/([?&]key=)[^&\s"']+/gi, '$1[REDACTED]')
    .replace(/(bearer\s+)[A-Za-z0-9._-]+/gi, '$1[REDACTED]')
    .replace(/sk-[0-9A-Za-z_-]{10,}/g, '[REDACTED_KEY]');
}

function extractCitations(interaction: any): Array<{ url: string; title?: string }> {
  const seen = new Set<string>();
  const citations: Array<{ url: string; title?: string }> = [];
  for (const step of interaction.steps ?? []) {
    if (step.type === 'model_output') {
      for (const block of step.content ?? []) {
        if (block.type === 'text') {
          for (const ann of block.annotations ?? []) {
            if (ann.type === 'url_citation' && typeof ann.url === 'string' && isSafeHttpUrlServer(ann.url)) {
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
  const rawMessage = err instanceof Error ? err.message : 'Unexpected error.';
  console.error('Gemini API error:', redactSecrets(rawMessage).slice(0, 500));
  if (rawMessage.includes('PERMISSION_DENIED') || rawMessage.includes('API_KEY_INVALID') || rawMessage.includes('API key')) {
    return res.status(401).json({
      error: 'AI service authentication failed. Please check the server GEMINI_API_KEY configuration in Settings > Secrets.',
    });
  }
  if (rawMessage.includes('RESOURCE_EXHAUSTED') || rawMessage.includes('429')) {
    return res.status(429).json({
      error: 'Rate limit reached on the free Gemini tier. Please wait a moment and try again.',
    });
  }
  return res.status(502).json({
    error: 'The AI service is temporarily unavailable. Please try again in a moment.',
  });
}

// --- In-Memory Sliding-Window Rate Limiter ---
interface RateBucket {
  count: number;
  resetAt: number;
}
function createRateLimiter(options: { max: number; windowMs: number; name: string }) {
  const buckets = new Map<string, RateBucket>();
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of buckets.entries()) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
  }, options.windowMs);
  cleanupTimer.unref?.();

  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${options.name}:${ip}`;
    const now = Date.now();
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      if (buckets.size > 5000) {
        const firstKey = buckets.keys().next().value;
        if (firstKey) buckets.delete(firstKey);
      }
      bucket = { count: 1, resetAt: now + options.windowMs };
      buckets.set(key, bucket);
      return next();
    }
    if (bucket.count >= options.max) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: 'Too many requests. Please wait a moment and try again.',
      });
    }
    bucket.count += 1;
    return next();
  };
}

function verifySameOrigin(req: express.Request, res: express.Response, next: express.NextFunction) {
  const origin = req.headers.origin;
  if (!origin) return next();
  try {
    const originUrl = new URL(origin);
    const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
    const requestHost = (forwardedHost || req.headers.host || '').trim().toLowerCase();
    const allowedHosts = new Set<string>();
    if (requestHost) allowedHosts.add(requestHost);
    if (process.env.APP_URL) {
      try {
        allowedHosts.add(new URL(process.env.APP_URL).host.toLowerCase());
      } catch {
        // ignore invalid APP_URL
      }
    }
    if (allowedHosts.size > 0 && !allowedHosts.has(originUrl.host.toLowerCase())) {
      return res.status(403).json({ error: 'Cross-origin request rejected.' });
    }
    return next();
  } catch {
    return res.status(403).json({ error: 'Invalid request origin.' });
  }
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

// Baseline HTTP security headers (iframe-safe: no X-Frame-Options: DENY)
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

app.use(express.json({ limit: '256kb' }));

const geminiRateLimit = createRateLimiter({ name: 'gemini', max: 20, windowMs: 60_000 });
const collectRateLimit = createRateLimiter({ name: 'collect', max: 15, windowMs: 60_000 });
const directoryRateLimit = createRateLimiter({ name: 'directory', max: 120, windowMs: 60_000 });
const screenshotRateLimit = createRateLimiter({ name: 'screenshot', max: 60, windowMs: 60_000 });

app.use('/api/gemini', verifySameOrigin, geminiRateLimit);
app.use('/api/directory', directoryRateLimit);

// --- API: Collect & Group Links ---
app.post('/api/collect', verifySameOrigin, collectRateLimit, async (req, res) => {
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
const DOMAIN_SHELF_SPECS = [
  { tld: 'com', title: 'Commercial & Global Web', description: 'Top .com websites sorted A–Z from the 1M index.', accentColor: '#0284C7' },
  { tld: 'org', title: 'Organizations & Knowledge', description: 'Encyclopedias, nonprofits, and open projects on .org.', accentColor: '#4F46E5' },
  { tld: 'net', title: 'Networks & Infrastructure', description: 'Core internet services and platforms on .net.', accentColor: '#0891B2' },
  { tld: 'io', title: 'Developer & Product Tools', description: 'Modern software platforms and web apps on .io.', accentColor: '#7C3AED' },
  { tld: 'dev', title: 'Engineering & Docs', description: 'Developer documentation, frameworks, and tools on .dev.', accentColor: '#0EA5E9' },
  { tld: 'ai', title: 'AI & Intelligence', description: 'Leading research labs and AI products on .ai.', accentColor: '#2563EB' },
  { tld: 'edu', title: 'Universities & Research', description: 'Academic institutions and open learning hubs on .edu.', accentColor: '#0D9488' },
  { tld: 'gov', title: 'Public & Science Agencies', description: 'Public data portals and official agencies on .gov.', accentColor: '#0369A1' },
] as const;

// "What does the user do here?" — intent/activity shelves across all 1M domains
const ACTIVITY_SHELF_SPECS = [
  {
    id: 'watch',
    title: 'Watch & Listen',
    description: 'Stream videos, movies, live broadcasts, music, and podcasts.',
    accentColor: '#7C3AED',
  },
  {
    id: 'connect',
    title: 'Chat, Share & Connect',
    description: 'Message people, join communities, follow creators, and discuss topics.',
    accentColor: '#0284C7',
  },
  {
    id: 'learn',
    title: 'Read, Learn & Research',
    description: 'Read news, look up knowledge, study courses, and explore research.',
    accentColor: '#0D9488',
  },
  {
    id: 'create',
    title: 'Use AI & Create',
    description: 'Write, design, brainstorm, and work with AI assistants and creative tools.',
    accentColor: '#2563EB',
  },
  {
    id: 'build',
    title: 'Code, Build & Host',
    description: 'Write code, ship apps, read developer docs, and manage cloud projects.',
    accentColor: '#0EA5E9',
  },
  {
    id: 'shop',
    title: 'Shop, Pay & Book',
    description: 'Buy products, manage stores, handle payments, and book travel.',
    accentColor: '#0891B2',
  },
  {
    id: 'play',
    title: 'Play Games & Unwind',
    description: 'Play games, follow sports, check entertainment, and relax.',
    accentColor: '#4F46E5',
  },
  {
    id: 'find',
    title: 'Search & Browse Daily',
    description: 'Search the web, open everyday portals, check weather, and navigate quickly.',
    accentColor: '#0369A1',
  },
] as const;

const ACTIVITY_CODE_INFRA = 255;
const ACTIVITY_ID_TO_CODE = new Map<string, number>();
ACTIVITY_SHELF_SPECS.forEach((spec, idx) => ACTIVITY_ID_TO_CODE.set(spec.id, idx));

const CURATED_ACTIVITY_DOMAINS: Array<[string, string[]]> = [
  ['watch', [
    'youtube.com', 'youtu.be', 'netflix.com', 'spotify.com', 'twitch.tv', 'vimeo.com',
    'soundcloud.com', 'tiktok.com', 'amazonvideo.com', 'max.com', 'imdb.com', 'roku.com',
    'disneyplus.com', 'hulu.com', 'crunchyroll.com', 'plex.tv', 'dailymotion.com',
    'deezer.com', 'bandcamp.com', 'pandora.com', 'ted.com', 'primevideo.com',
    'peacocktv.com', 'paramountplus.com', 'apple.tv', 'music.apple.com', 'tidal.com',
    'last.fm', 'bilibili.com', 'nicovideo.jp', 'rumble.com', 'letterboxd.com',
  ]],
  ['connect', [
    'facebook.com', 'instagram.com', 'linkedin.com', 'x.com', 'twitter.com', 'reddit.com',
    'whatsapp.com', 'whatsapp.net', 'wa.me', 'discord.com', 'discord.gg', 'pinterest.com',
    'snapchat.com', 'telegram.org', 't.me', 'tumblr.com', 'vk.com', 'vk.ru', 'flickr.com',
    'quora.com', 'threads.net', 'mastodon.social', 'bsky.app', 'slack.com', 'zoom.us',
    'webex.com', 'skype.com', 'signal.org', 'wechat.com', 'line.me', 'messenger.com',
    'meetup.com', 'hackernews.com', 'news.ycombinator.com', 'weibo.com',
  ]],
  ['learn', [
    'wikipedia.org', 'wikimedia.org', 'archive.org', 'nih.gov', 'mit.edu', 'nature.com',
    'sciencedirect.com', 'researchgate.net', 'nytimes.com', 'bbc.com', 'bbc.co.uk',
    'theguardian.com', 'cnn.com', 'reuters.com', 'forbes.com', 'medium.com', 'who.int',
    'nist.gov', 'europa.eu', 'creativecommons.org', 'doi.org', 'www.gov.uk', 'gov.uk',
    'stanford.edu', 'harvard.edu', 'berkeley.edu', 'cornell.edu', 'columbia.edu',
    'ox.ac.uk', 'cam.ac.uk', 'arxiv.org', 'coursera.org', 'edx.org', 'udemy.com',
    'khanacademy.org', 'britannica.com', 'substack.com', 'npr.org', 'apnews.com',
    'bloomberg.com', 'wsj.com', 'washingtonpost.com', 'economist.com', 'nasa.gov',
    'cdc.gov', 'epa.gov', 'fda.gov', 'goodreads.com', 'springer.com', 'ieee.org',
  ]],
  ['create', [
    'chatgpt.com', 'openai.com', 'claude.ai', 'anthropic.com', 'canva.com', 'adobe.com',
    'figma.com', 'notion.so', 'miro.com', 'character.ai', 'perplexity.ai', 'midjourney.com',
    'huggingface.co', 'replicate.com', 'runwayml.com', 'grammarly.com', 'dropbox.com',
    'office.com', 'office.net', 'office365.com', 'sharepoint.com', 'outlook.com',
    'icloud.com', 'wps.com', 'salesforce.com', 'intuit.com', 'zendesk.com', 'forms.gle',
    'trello.com', 'asana.com', 'monday.com', 'airtable.com', 'linear.app', 'box.com',
    'wetransfer.com', 'calendly.com', 'behance.net', 'dribbble.com', 'unsplash.com',
    'pexels.com', 'shutterstock.com', 'freepik.com',
  ]],
  ['build', [
    'github.com', 'github.io', 'wordpress.org', 'wordpress.com', 'mozilla.org', 'apache.org',
    'nginx.org', 'nginx.com', 'w3.org', 'ubuntu.com', 'sourceforge.net', 'sentry.io',
    'datadoghq.com', 'wixsite.com', 'stackoverflow.com', 'stackexchange.com', 'npmjs.com',
    'vercel.com', 'netlify.com', 'gitlab.com', 'bitbucket.org', 'docker.com', 'kubernetes.io',
    'python.org', 'rust-lang.org', 'reactjs.org', 'react.dev', 'nodejs.org', 'aws.dev',
    'amazon.dev', 'workers.dev', 'pages.dev', 'azure.com', 'oracle.com', 'ibm.com',
    'cisco.com', 'cloudflare.com', 'digitalocean.com', 'heroku.com', 'supabase.com',
    'firebase.google.com', 'codepen.io', 'replit.com', 'adobe.io', 'epicgames.dev',
  ]],
  ['shop', [
    'amazon.com', 'ebay.com', 'shopify.com', 'myshopify.com', 'paypal.com', 'stripe.com',
    'ozon.ru', 'mobile.de', 'walmart.com', 'target.com', 'etsy.com', 'aliexpress.com',
    'alibaba.com', 'booking.com', 'airbnb.com', 'expedia.com', 'tripadvisor.com', 'uber.com',
    'doordash.com', 'bestbuy.com', 'ikea.com', 'apple.com', 'samsung.com', 'xiaomi.com',
    'hp.com', 'linktr.ee', 'nike.com', 'adidas.com', 'zara.com', 'hm.com', 'shein.com',
    'mercari.com', 'rakuten.co.jp', 'flipkart.com', 'coinbase.com', 'binance.com',
    'chase.com', 'bankofamerica.com', 'wellsfargo.com', 'wise.com', 'revolut.com',
    'kayak.com', 'skyscanner.net', 'yelp.com', 'instacart.com', 'costco.com',
  ]],
  ['play', [
    'roblox.com', 'epicgames.com', 'steampowered.com', 'unity3d.com', 'playstation.net',
    'xbox.com', 'nintendo.com', 'ign.com', 'chess.com', 'ea.com', 'blizzard.com',
    'riotgames.com', 'minecraft.net', 'fortnite.com', 'espn.com', 'nba.com', 'nfl.com',
    'fifa.com', 'mlb.com', 'nhl.com', 'formula1.com', 'lichess.org', 'itch.io',
    'gog.com', 'nexusmods.com', 'fandom.com', 'gamepedia.com', 'gamespot.com',
    'polygon.com', 'kotaku.com', 'transfermarkt.com', 'flashscore.com', 'sofascore.com',
  ]],
  ['find', [
    'google.com', 'bing.com', 'yahoo.com', 'baidu.com', 'yandex.ru', 'msn.com', 'live.com',
    'mail.ru', 'qq.com', 'dzen.ru', 'opera.com', 'brave.com', 'duckduckgo.com', 'bit.ly',
    'goo.gl', 'archive.is', 'archive.ph', 't-online.de', 'comcast.net', 'telekom.net',
    'microsoft.com', 'android.com', 'windows.com', 'avast.com', 'kaspersky.com',
    'godaddy.com', 'namecheap.com', 'gravatar.com', 'weather.com', 'accuweather.com',
    'speedtest.net', 'wolframalpha.com', 'timeanddate.com', 'deepl.com', 'maps.google.com',
    'yelp.com', 'craigslist.org', 'blogspot.com',
  ]],
];

const CURATED_ACTIVITY_MAP = new Map<string, number>();
for (const [id, domainList] of CURATED_ACTIVITY_DOMAINS) {
  const code = ACTIVITY_ID_TO_CODE.get(id);
  if (code === undefined) continue;
  for (const domain of domainList) {
    CURATED_ACTIVITY_MAP.set(domain, code);
  }
}

const INFRA_RE = /(?:^|[.-])(cdn|dns|ns\d*|edge|static|assets|cache|gtm|analytics|telemetry|metrics|track|tracker|adservice|doubleclick|syndication|ads|adsystem|fbcdn|twimg|gstatic|googleusercontent|googleapis|googlevideo|googletagmanager|cloudfront|akamaized|akamai|akadns|fastly|edgesuite|edgekey|trafficmanager|azurefd|azureedge|msedge|ytimg|nflxso|nflximg|rbxcdn|ttvnw|tiktokcdn|tiktokv|aaplimg|gvt\d*|gtld-servers|root-servers|lencr|digicert|pki|hcaptcha|recaptcha|crashlytics|appsflyersdk|app-measurement|onelink|omtrdc|scorecardresearch|criteo|applovin|awswaf|ipify|msftconnecttest|dns-parking|registrar-servers|domaincontrol|windowsupdate|spov|b-cdn|cdn77|trbcdn|okcdn|crcdn|ksyuncdn|cdngslb|bytefcdn|alibabadns|alidns|shifen|gandi|dnsowl|dnsmadeeasy|jomodns|ttdns|sl-reverse|publicnode|myfritz|quickconnect|online-metrix|forter|amplitude|adtrafficquality|2mdn|ezviz7|hicloudcam|centinel-analytica|triplinkintl|gwfb|dotaplabs|supertms|virginm|lsrelayaccess|mybluehost|netcraze|pushy|astrumu|h264|pv-cdn|skyhigh|meraki|telecid|wsdvs|mtgglobals)(?:[.-]|$)/;

const WATCH_RE = /(video|stream|movie|film|music|audio|radio|podcast|tube|flix|cinema|watch|sound|song|lyric|tvshow|anime|subtitle|plex|iptv|broadcast)/;
const CONNECT_RE = /(social|chat|forum|community|message|messenger|dating|meet|friend|club|talk|group|inbox|webmail|mail|email|board|thread|bbs|chan)/;
const LEARN_RE = /(news|wiki|journal|press|times|herald|tribune|gazette|daily|magazine|learn|study|course|school|college|univ|academy|library|book|novel|read|blog|research|science|health|med|clinic|hospital|scholar|doctor|dict|encyclop|edu|history|law|legal|gov)/;
const CREATE_RE = /(gpt|llm|openai|claude|prompt|design|studio|creative|photo|image|pixel|draw|paint|font|icon|logo|color|canvas|slide|resume|write|writer|copy|note|task|plan|office|crm|team|collab|edit|editor|pdf|svg|render|vector|ai-)/;
const BUILD_RE = /(dev|code|coder|coding|git|api|sdk|stack|linux|unix|docker|cloud|server|host|hosting|domain|repo|lab|bot|tech|soft|software|app|web|site|cms|plugin|theme|script|npm|docs|manual|guide|cyber|sec|vpn|crypto|node|rust|python|java|php|sql|data)/;
const SHOP_RE = /(shop|store|buy|cart|mall|market|mart|deal|sale|price|pay|bank|card|credit|loan|invest|trade|wallet|tax|insur|finance|money|travel|trip|hotel|flight|tour|ticket|car|auto|motor|realty|estate|house|home|rent|food|pizza|cafe|restaurant|recipe|cook|fashion|shoe|wear|gift|pet|baby|clinic|pharmacy|delivery|freight|express|cargo|airline)/;
const PLAY_RE = /(game|gaming|gamer|play|sport|soccer|football|basket|baseball|tennis|golf|racing|race|bet|casino|poker|lotto|slot|fun|joke|meme|comic|manga|puzzle|quiz|trivia|chess|craft|quest|esport|league|score|fifa|nba|nfl|mlb|nhl|bingo|arcade)/;

function classifyDomainActivity(domain: string): number {
  const curated = CURATED_ACTIVITY_MAP.get(domain);
  if (curated !== undefined) return curated;

  if (INFRA_RE.test(domain)) return ACTIVITY_CODE_INFRA;

  const dotIdx = domain.lastIndexOf('.');
  const tld = dotIdx > 0 ? domain.slice(dotIdx + 1) : '';
  const base = dotIdx > 0 ? domain.slice(0, dotIdx) : domain;

  // High-signal TLD shortcuts
  if (tld === 'edu' || tld === 'gov' || tld === 'mil' || domain.includes('.edu.') || domain.includes('.gov.') || domain.includes('.ac.')) {
    return 2; // learn
  }
  if (tld === 'ai') return 3; // create
  if (tld === 'dev') return 4; // build
  if (tld === 'tv' || tld === 'fm' || tld === 'film' || tld === 'music' || tld === 'tube') return 0; // watch
  if (tld === 'shop' || tld === 'store' || tld === 'market' || tld === 'bank' || tld === 'travel' || tld === 'hotels') return 5; // shop
  if (tld === 'game' || tld === 'games' || tld === 'gg' || tld === 'fun' || tld === 'bet' || tld === 'casino') return 6; // play
  if (tld === 'news' || tld === 'press' || tld === 'blog' || tld === 'wiki' || tld === 'academy' || tld === 'university') return 2; // learn
  if (tld === 'chat' || tld === 'social' || tld === 'community' || tld === 'forum') return 1; // connect

  if (WATCH_RE.test(base)) return 0;
  if (CONNECT_RE.test(base)) return 1;
  if (LEARN_RE.test(base)) return 2;
  if (CREATE_RE.test(base)) return 3;
  if (SHOP_RE.test(base)) return 5;
  if (PLAY_RE.test(base)) return 6;
  if (BUILD_RE.test(base) || tld === 'io') return 4;
  return 7; // find (everyday search, portals, utilities)
}

interface CachedDirectoryEntry {
  rank: number;
  domain: string;
  url: string;
  tld: string;
  activity: string;
}

interface CachedDirectoryShelf {
  id: string;
  tld?: string;
  title: string;
  description: string;
  accentColor: string;
  totalCount: number;
  items: CachedDirectoryEntry[];
}

interface DirectoryIndex {
  domains: string[];
  sortedDomainIndices: Int32Array;
  activityCodes: Uint8Array;
  totalSites: number;
  topTlds: Array<{ tld: string; count: number }>;
  shelves: CachedDirectoryShelf[];
  activityShelves: CachedDirectoryShelf[];
}
let cachedDirectory: DirectoryIndex | null = null;

function getActivityIdFromCode(code: number): string {
  if (code >= 0 && code < ACTIVITY_SHELF_SPECS.length) {
    return ACTIVITY_SHELF_SPECS[code].id;
  }
  return 'infra';
}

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

  const activityCodes = new Uint8Array(domains.length);
  const activityCounts = new Int32Array(ACTIVITY_SHELF_SPECS.length);
  const activityCuratedBuckets: CachedDirectoryEntry[][] = ACTIVITY_SHELF_SPECS.map(() => []);
  const activityFallbackBuckets: CachedDirectoryEntry[][] = ACTIVITY_SHELF_SPECS.map(() => []);

  const shelfBuckets = new Map<string, CachedDirectoryEntry[]>();
  const shelfCounts = new Map<string, number>();
  for (const spec of DOMAIN_SHELF_SPECS) {
    shelfBuckets.set(spec.tld, []);
    shelfCounts.set(spec.tld, 0);
  }

  for (let i = 0; i < domains.length; i++) {
    const domain = domains[i];
    const actCode = classifyDomainActivity(domain);
    activityCodes[i] = actCode;

    if (actCode < ACTIVITY_SHELF_SPECS.length) {
      activityCounts[actCode]++;
      const isCurated = CURATED_ACTIVITY_MAP.has(domain);
      if (isCurated && activityCuratedBuckets[actCode].length < 15) {
        activityCuratedBuckets[actCode].push(toDirectoryEntry(i + 1, domain, actCode));
      } else if (!isCurated && activityFallbackBuckets[actCode].length < 15) {
        activityFallbackBuckets[actCode].push(toDirectoryEntry(i + 1, domain, actCode));
      }
    }

    const dotIdx = domain.lastIndexOf('.');
    if (dotIdx <= 0 || dotIdx >= domain.length - 1) continue;
    const tld = domain.slice(dotIdx + 1);
    const bucket = shelfBuckets.get(tld);
    if (!bucket) continue;
    shelfCounts.set(tld, (shelfCounts.get(tld) || 0) + 1);
    if (bucket.length < 15) {
      bucket.push(toDirectoryEntry(i + 1, domain, actCode));
    }
  }

  const sortedDomainIndices = new Int32Array(domains.length);
  for (let i = 0; i < domains.length; i++) {
    sortedDomainIndices[i] = i;
  }
  sortedDomainIndices.sort((a, b) => {
    const da = domains[a];
    const db = domains[b];
    if (da < db) return -1;
    if (da > db) return 1;
    return a - b;
  });

  const topTlds = Array.from(tldCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([tld, count]) => ({ tld, count }));

  const shelves: CachedDirectoryShelf[] = DOMAIN_SHELF_SPECS.map((spec) => {
    const items = (shelfBuckets.get(spec.tld) || []).sort((a, b) =>
      a.domain < b.domain ? -1 : a.domain > b.domain ? 1 : a.rank - b.rank,
    );
    return {
      id: spec.tld,
      tld: spec.tld,
      title: spec.title,
      description: spec.description,
      accentColor: spec.accentColor,
      totalCount: shelfCounts.get(spec.tld) || 0,
      items,
    };
  }).filter((shelf) => shelf.totalCount > 0);

  const activityShelves: CachedDirectoryShelf[] = ACTIVITY_SHELF_SPECS.map((spec, idx) => {
    const combined = [...activityCuratedBuckets[idx]];
    for (const fallback of activityFallbackBuckets[idx]) {
      if (combined.length >= 15) break;
      combined.push(fallback);
    }
    combined.sort((a, b) => (a.domain < b.domain ? -1 : a.domain > b.domain ? 1 : a.rank - b.rank));
    return {
      id: spec.id,
      title: spec.title,
      description: spec.description,
      accentColor: spec.accentColor,
      totalCount: activityCounts[idx],
      items: combined,
    };
  }).filter((shelf) => shelf.totalCount > 0);

  cachedDirectory = {
    domains,
    sortedDomainIndices,
    activityCodes,
    totalSites: domains.length,
    topTlds,
    shelves,
    activityShelves,
  };
  return cachedDirectory;
}

function toDirectoryEntry(rank: number, domain: string, activityCode?: number): CachedDirectoryEntry {
  return {
    rank,
    domain,
    url: `https://${domain}`,
    tld: domain.includes('.') ? domain.slice(domain.lastIndexOf('.') + 1) : '',
    activity: activityCode !== undefined ? getActivityIdFromCode(activityCode) : 'find',
  };
}

app.get('/api/directory/stats', (_req, res) => {
  try {
    const idx = loadDirectoryIndex();
    return res.json({
      totalSites: idx.totalSites,
      topTlds: idx.topTlds,
      activities: idx.activityShelves.map((s) => ({
        id: s.id,
        title: s.title,
        count: s.totalCount,
      })),
    });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to load directory stats.' });
  }
});

app.get('/api/directory/shelves', (req, res) => {
  try {
    const idx = loadDirectoryIndex();
    const group = req.query.group === 'domain' ? 'domain' : 'intent';
    return res.json({
      totalSites: idx.totalSites,
      group,
      shelves: group === 'domain' ? idx.shelves : idx.activityShelves,
    });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to load directory shelves.' });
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
      items.push(toDirectoryEntry(rankIdx + 1, idx.domains[rankIdx], idx.activityCodes[rankIdx]));
    }
    items.sort((a, b) => (a.domain < b.domain ? -1 : a.domain > b.domain ? 1 : a.rank - b.rank));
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
    const activity = typeof req.query.activity === 'string' ? req.query.activity.trim().toLowerCase().slice(0, 24) : '';
    const targetActivityCode = activity ? ACTIVITY_ID_TO_CODE.get(activity) : undefined;
    const sortMode = req.query.sort === 'rank' ? 'rank' : 'domain';
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 36));
    const page = Math.max(1, Math.floor(Number(req.query.page) || 1));
    const minRank = Math.max(1, Math.floor(Number(req.query.minRank) || 1));
    const maxRank = Math.min(idx.totalSites, Math.max(minRank, Math.floor(Number(req.query.maxRank) || idx.totalSites)));

    const startIdx = minRank - 1;
    const endIdx = maxRank; // exclusive
    const fullRange = minRank === 1 && maxRank === idx.totalSites;

    // Fast path when no search/TLD/activity filter is active
    if (!q && !tld && targetActivityCode === undefined && (sortMode === 'rank' || fullRange)) {
      const totalMatches = Math.max(0, endIdx - startIdx);
      const offset = (sortMode === 'domain' ? 0 : startIdx) + (page - 1) * limit;
      const items = [];
      const upper = Math.min(sortMode === 'domain' ? idx.totalSites : endIdx, offset + limit);
      for (let i = offset; i < upper; i++) {
        const domainIdx = sortMode === 'domain' ? idx.sortedDomainIndices[i] : i;
        items.push(toDirectoryEntry(domainIdx + 1, idx.domains[domainIdx], idx.activityCodes[domainIdx]));
      }
      return res.json({
        totalSites: idx.totalSites,
        totalMatches,
        page,
        limit,
        sort: sortMode,
        items,
      });
    }

    const tldSuffix = tld ? `.${tld}` : '';
    const skip = (page - 1) * limit;
    let totalMatches = 0;
    const items = [];

    if (sortMode === 'domain') {
      for (let i = 0; i < idx.totalSites; i++) {
        const domainIdx = idx.sortedDomainIndices[i];
        if (domainIdx < startIdx || domainIdx >= endIdx) continue;
        if (targetActivityCode !== undefined && idx.activityCodes[domainIdx] !== targetActivityCode) continue;
        const domain = idx.domains[domainIdx];
        if (tldSuffix && !domain.endsWith(tldSuffix)) continue;
        if (q && !domain.includes(q)) continue;
        if (totalMatches >= skip && items.length < limit) {
          items.push(toDirectoryEntry(domainIdx + 1, domain, idx.activityCodes[domainIdx]));
        }
        totalMatches++;
      }
    } else {
      for (let i = startIdx; i < endIdx; i++) {
        if (targetActivityCode !== undefined && idx.activityCodes[i] !== targetActivityCode) continue;
        const domain = idx.domains[i];
        if (tldSuffix && !domain.endsWith(tldSuffix)) continue;
        if (q && !domain.includes(q)) continue;
        if (totalMatches >= skip && items.length < limit) {
          items.push(toDirectoryEntry(i + 1, domain, idx.activityCodes[i]));
        }
        totalMatches++;
      }
    }

    return res.json({
      totalSites: idx.totalSites,
      totalMatches,
      page,
      limit,
      sort: sortMode,
      items,
    });
  } catch (err) {
    return res.status(500).json({ error: err instanceof Error ? err.message : 'Unable to search directory.' });
  }
});

// --- API: Webpage Screenshot Proxy (SSRF-safe, cached, rate-limited) ---
interface CachedScreenshot {
  buffer: Buffer;
  contentType: string;
  cachedAt: number;
}

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const SCREENSHOT_CACHE_MAX_ITEMS = 220;
const SCREENSHOT_CACHE_MAX_BYTES = 30 * 1024 * 1024;
const SCREENSHOT_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const SCREENSHOT_MIN_BYTES = 1500;
const SCREENSHOT_MAX_BYTES = 2_000_000;
const SCREENSHOT_MAX_CONCURRENT = 6;

const screenshotCache = new Map<string, CachedScreenshot>();
let screenshotCacheBytes = 0;
const inFlightScreenshots = new Map<string, Promise<CachedScreenshot | null>>();

let activeScreenshotFetches = 0;
const screenshotQueue: Array<() => void> = [];

function acquireScreenshotSlot(): Promise<void> {
  if (activeScreenshotFetches < SCREENSHOT_MAX_CONCURRENT) {
    activeScreenshotFetches++;
    return Promise.resolve();
  }
  if (screenshotQueue.length > 48) {
    return Promise.reject(new Error('Screenshot queue busy.'));
  }
  return new Promise<void>((resolve) => {
    screenshotQueue.push(() => {
      activeScreenshotFetches++;
      resolve();
    });
  });
}

function releaseScreenshotSlot(): void {
  activeScreenshotFetches = Math.max(0, activeScreenshotFetches - 1);
  const next = screenshotQueue.shift();
  if (next) next();
}

function getCachedScreenshot(key: string): CachedScreenshot | null {
  const entry = screenshotCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > SCREENSHOT_CACHE_TTL_MS) {
    screenshotCache.delete(key);
    screenshotCacheBytes = Math.max(0, screenshotCacheBytes - entry.buffer.byteLength);
    return null;
  }
  // Refresh LRU recency
  screenshotCache.delete(key);
  screenshotCache.set(key, entry);
  return entry;
}

function setCachedScreenshot(key: string, entry: CachedScreenshot): void {
  const existing = screenshotCache.get(key);
  if (existing) {
    screenshotCache.delete(key);
    screenshotCacheBytes = Math.max(0, screenshotCacheBytes - existing.buffer.byteLength);
  }
  while (
    screenshotCache.size >= SCREENSHOT_CACHE_MAX_ITEMS ||
    screenshotCacheBytes + entry.buffer.byteLength > SCREENSHOT_CACHE_MAX_BYTES
  ) {
    const oldestKey = screenshotCache.keys().next().value;
    if (!oldestKey) break;
    const oldest = screenshotCache.get(oldestKey);
    screenshotCache.delete(oldestKey);
    if (oldest) {
      screenshotCacheBytes = Math.max(0, screenshotCacheBytes - oldest.buffer.byteLength);
    }
  }
  screenshotCache.set(key, entry);
  screenshotCacheBytes += entry.buffer.byteLength;
}

async function readImageResponse(
  response: Response,
): Promise<CachedScreenshot | null> {
  if (!response.ok) return null;
  const rawType = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!ALLOWED_IMAGE_TYPES.has(rawType)) return null;

  const reader = response.body?.getReader();
  if (!reader) return null;

  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < SCREENSHOT_MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    if (total + value.byteLength > SCREENSHOT_MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
    total += value.byteLength;
  }
  if (total < SCREENSHOT_MIN_BYTES) return null;
  return {
    buffer: Buffer.concat(chunks),
    contentType: rawType,
    cachedAt: Date.now(),
  };
}

async function fetchFromMshots(targetUrl: string): Promise<CachedScreenshot | null> {
  const upstream = `https://s0.wp.com/mshots/v1/${encodeURIComponent(targetUrl)}?w=960&h=600`;
  try {
    const response = await fetch(upstream, {
      method: 'GET',
      redirect: 'manual',
      headers: {
        'User-Agent': 'LinkSphere/1.0 (+https://linksphere.app)',
        Accept: 'image/webp,image/jpeg,image/png',
      },
      signal: AbortSignal.timeout(4500),
    });
    // mShots returns 307 -> /default when a site isn't rendered yet; fall through to thum.io.
    if (response.status !== 200) return null;
    return await readImageResponse(response);
  } catch {
    return null;
  }
}

async function fetchFromThumIo(targetUrl: string): Promise<CachedScreenshot | null> {
  let upstream = `https://image.thum.io/get/width/960/crop/600/noanimate/${targetUrl}`;
  for (let hop = 0; hop <= 2; hop++) {
    try {
      const response = await fetch(upstream, {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent': 'LinkSphere/1.0 (+https://linksphere.app)',
          Accept: 'image/webp,image/png,image/jpeg',
        },
        signal: AbortSignal.timeout(9500),
      });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) return null;
        const nextParsed = new URL(location, upstream);
        const host = nextParsed.hostname.toLowerCase();
        if (nextParsed.protocol !== 'https:' || (host !== 'thum.io' && !host.endsWith('.thum.io'))) {
          return null;
        }
        upstream = nextParsed.toString();
        continue;
      }
      return await readImageResponse(response);
    } catch {
      return null;
    }
  }
  return null;
}

async function resolveScreenshot(normalizedUrl: string): Promise<CachedScreenshot | null> {
  await acquireScreenshotSlot();
  try {
    const mshot = await fetchFromMshots(normalizedUrl);
    if (mshot) return mshot;
    return await fetchFromThumIo(normalizedUrl);
  } finally {
    releaseScreenshotSlot();
  }
}

app.get('/api/screenshot', screenshotRateLimit, async (req, res) => {
  const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
  const bypassCache = req.query.refresh === '1';
  if (!rawUrl || rawUrl.length > 1000) {
    return res.status(400).json({ error: 'Valid webpage URL is required.' });
  }

  let normalizedUrl: string;
  try {
    const parsed = await assertPublicHttpUrl(rawUrl);
    parsed.hash = '';
    normalizedUrl = parsed.toString();
  } catch (err) {
    return res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid URL.' });
  }

  if (!bypassCache) {
    const cached = getCachedScreenshot(normalizedUrl);
    if (cached) {
      res.setHeader('Content-Type', cached.contentType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      return res.send(cached.buffer);
    }
  }

  try {
    let pending = bypassCache ? undefined : inFlightScreenshots.get(normalizedUrl);
    if (!pending) {
      pending = resolveScreenshot(normalizedUrl).finally(() => {
        inFlightScreenshots.delete(normalizedUrl);
      });
      inFlightScreenshots.set(normalizedUrl, pending);
    }
    const result = await pending;
    if (!result) {
      res.setHeader('Cache-Control', 'public, max-age=120');
      return res.status(404).json({ error: 'Screenshot unavailable.' });
    }
    setCachedScreenshot(normalizedUrl, result);
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(result.buffer);
  } catch {
    res.setHeader('Cache-Control', 'public, max-age=60');
    return res.status(503).json({ error: 'Screenshot service busy.' });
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
