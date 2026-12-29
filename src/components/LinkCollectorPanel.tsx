import { useState } from 'react';
import {
  Bookmark,
  Check,
  ExternalLink,
  FolderPlus,
  Globe,
  Loader2,
  Search,
  X,
} from 'lucide-react';
import type { CollectedSiteGroup, ScanResult } from '../types/linksphere';
import { getDomainCoverColor, hexToRgba, isSafeHttpUrl } from '../lib/colors';

interface LinkCollectorPanelProps {
  onScanComplete?: (result: ScanResult) => void;
  onSaveLink: (payload: { url: string; domain: string; title: string; sourcePageUrl: string }) => void;
  onSaveGroupAsCollection: (group: CollectedSiteGroup, sourcePageUrl: string) => void;
  onOpenPreview: (payload: { url: string; domain: string; title: string; sourcePageUrl: string }) => void;
  savedUrls: Set<string>;
}

export function LinkCollectorPanel({
  onScanComplete,
  onSaveLink,
  onSaveGroupAsCollection,
  onOpenPreview,
  savedUrls,
}: LinkCollectorPanelProps) {
  const [urlInput, setUrlInput] = useState('');
  const [isScanning, setIsScanning] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<ScanResult | null>(null);
  const [siteFilter, setSiteFilter] = useState('');
  const [savedGroups, setSavedGroups] = useState<Set<string>>(new Set());

  async function handleScan(targetUrl?: string) {
    const queryUrl = (targetUrl ?? urlInput).trim();
    if (!queryUrl) {
      setError('Enter a webpage URL to collect its links.');
      return;
    }
    setUrlInput(queryUrl);
    setIsScanning(true);
    setError('');
    try {
      const response = await fetch('/api/collect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: queryUrl }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Could not read that webpage.');
      }
      setResult(data as ScanResult);
      setSiteFilter('');
      setSavedGroups(new Set());
      onScanComplete?.(data as ScanResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to collect links.');
    } finally {
      setIsScanning(false);
    }
  }

  const filteredGroups = result
    ? result.siteGroups.filter((group) => {
        const q = siteFilter.trim().toLowerCase();
        if (!q) return true;
        return (
          group.domain.toLowerCase().includes(q) ||
          group.links.some(
            (l) => l.url.toLowerCase().includes(q) || l.label.toLowerCase().includes(q),
          )
        );
      })
    : [];

  return (
    <section className="space-y-5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleScan();
        }}
        className="glass-panel rounded-3xl p-2 sm:p-2.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 focus-within:border-sky-400/60 transition-colors"
      >
        <div className="flex items-center gap-3 flex-1 min-w-0 px-3 py-2">
          <Globe className="w-5 h-5 text-sky-500 dark:text-sky-400 shrink-0" />
          <input
            type="text"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="Paste any webpage URL to collect & group links (e.g. news.ycombinator.com)"
            aria-label="Webpage URL to scan"
            className="w-full bg-transparent text-sm sm:text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-400 focus:outline-none"
          />
          {urlInput && !isScanning && (
            <button
              type="button"
              onClick={() => setUrlInput('')}
              aria-label="Clear URL"
              className="p-1 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        <button
          type="submit"
          disabled={isScanning}
          className="min-h-[44px] px-6 py-2.5 rounded-2xl bg-sky-500 hover:bg-sky-400 disabled:opacity-60 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          {isScanning ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Collecting…
            </>
          ) : (
            'Collect links'
          )}
        </button>
      </form>

      {!result && !isScanning && !error && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600 dark:text-slate-400 px-2">
          <span>Try scanning:</span>
          {['news.ycombinator.com', 'developer.mozilla.org', 'example.com'].map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => void handleScan(sample)}
              className="font-mono hover:text-sky-600 dark:hover:text-sky-400 underline underline-offset-4 decoration-slate-300 dark:decoration-slate-700 hover:decoration-sky-400 transition-colors cursor-pointer"
            >
              {sample}
            </button>
          ))}
        </div>
      )}

      {error && (
        <div className="glass-panel rounded-2xl px-5 py-4 flex items-center justify-between gap-4 border-rose-500/30">
          <p className="text-sm text-rose-700 dark:text-rose-300">{error}</p>
          <button
            type="button"
            onClick={() => setError('')}
            className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {result && (
        <div className="glass-panel rounded-3xl p-5 sm:p-6 space-y-5 animate-sheet-up">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-200/80 dark:border-slate-800/80 pb-4">
            <div className="min-w-0">
              <h3 className="font-display text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 truncate">
                {result.pageTitle || result.finalUrl}
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-x-2">
                <span className="font-mono tabular-nums text-sky-600 dark:text-sky-400 font-medium">
                  {result.totalLinks} links
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {result.siteGroups.length} websites
                </span>
                <span aria-hidden="true">·</span>
                <span className="truncate max-w-md">{result.finalUrl}</span>
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-slate-200/60 dark:bg-slate-800/70">
                <Search className="w-3.5 h-3.5 text-slate-500" />
                <input
                  type="text"
                  value={siteFilter}
                  onChange={(e) => setSiteFilter(e.target.value)}
                  placeholder="Filter domains…"
                  className="bg-transparent text-xs sm:text-sm w-36 sm:w-44 focus:outline-none text-slate-900 dark:text-slate-100 placeholder:text-slate-500"
                />
              </div>
              <button
                type="button"
                onClick={() => setResult(null)}
                aria-label="Close scan results"
                className="min-h-[40px] min-w-[40px] rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {filteredGroups.length === 0 ? (
            <p className="text-sm text-slate-600 dark:text-slate-400 py-6 text-center">
              {result.totalLinks === 0
                ? 'No http or https links were found on that page.'
                : 'No domains match that filter.'}
            </p>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 max-h-[460px] overflow-y-auto pr-1">
              {filteredGroups.map((group) => {
                const color = getDomainCoverColor(group.domain);
                const groupSaved = savedGroups.has(group.domain);
                return (
                  <div
                    key={group.domain}
                    className="rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800/80 bg-white/60 dark:bg-slate-900/50 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          aria-hidden="true"
                          className="w-3 h-3 rounded-sm shrink-0"
                          style={{ backgroundColor: color, boxShadow: `0 0 12px ${hexToRgba(color, 0.55)}` }}
                        />
                        <span className="font-display font-semibold text-base text-slate-900 dark:text-slate-100 truncate">
                          {group.domain}
                        </span>
                        <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                          {group.links.length}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onSaveGroupAsCollection(group, result.finalUrl);
                          setSavedGroups((prev) => new Set(prev).add(group.domain));
                        }}
                        className="inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1.5 rounded-lg text-sky-700 dark:text-sky-300 hover:bg-sky-500/15 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        {groupSaved ? <Check className="w-3.5 h-3.5" /> : <FolderPlus className="w-3.5 h-3.5" />}
                        {groupSaved ? 'Added' : 'Save group'}
                      </button>
                    </div>

                    <ul className="divide-y divide-slate-200/60 dark:divide-slate-800/70">
                      {group.links.slice(0, 10).map((item) => {
                        const isSaved = savedUrls.has(item.url);
                        const label = item.label || item.url.replace(/^https?:\/\/(www\.)?/i, '');
                        return (
                          <li key={item.url} className="py-2 flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                onOpenPreview({
                                  url: item.url,
                                  domain: group.domain,
                                  title: item.label || group.domain,
                                  sourcePageUrl: result.finalUrl,
                                })
                              }
                              className="text-left min-w-0 flex-1 group cursor-pointer"
                            >
                              <p className="text-sm text-slate-800 dark:text-slate-200 group-hover:text-sky-600 dark:group-hover:text-sky-400 truncate transition-colors">
                                {label}
                              </p>
                              <p className="text-xs font-mono text-slate-500 dark:text-slate-400 truncate">
                                {item.url}
                              </p>
                            </button>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() =>
                                  onSaveLink({
                                    url: item.url,
                                    domain: group.domain,
                                    title: item.label || group.domain,
                                    sourcePageUrl: result.finalUrl,
                                  })
                                }
                                aria-label={isSaved ? 'Saved' : `Save ${label}`}
                                className={`min-h-[34px] min-w-[34px] rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                                  isSaved
                                    ? 'text-sky-600 dark:text-sky-400 bg-sky-500/15'
                                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800'
                                }`}
                              >
                                <Bookmark className={`w-3.5 h-3.5 ${isSaved ? 'fill-current' : ''}`} />
                              </button>
                              {isSafeHttpUrl(item.url) && (
                                <a
                                  href={item.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  aria-label={`Open ${label}`}
                                  className="min-h-[34px] min-w-[34px] rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              )}
                            </div>
                          </li>
                        );
                      })}
                      {group.links.length > 10 && (
                        <li className="pt-2 text-xs text-slate-500 dark:text-slate-400">
                          +{group.links.length - 10} more links in {group.domain}
                        </li>
                      )}
                    </ul>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
