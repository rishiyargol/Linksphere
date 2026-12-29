import { useEffect, useState } from 'react';
import {
  Bookmark,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Loader2,
  Search,
  Shuffle,
  X,
} from 'lucide-react';
import type { DirectoryEntry, DirectoryResponse, DirectoryStats } from '../types/linksphere';
import { getDomainCoverColor, hexToRgba, isSafeHttpUrl } from '../lib/colors';

const RANK_TIERS = [
  { id: 'all', label: 'All 1M', min: 1, max: 1_000_000 },
  { id: '1k', label: 'Top 1K', min: 1, max: 1_000 },
  { id: '10k', label: '1K–10K', min: 1_001, max: 10_000 },
  { id: '100k', label: '10K–100K', min: 10_001, max: 100_000 },
  { id: '1m', label: '100K–1M', min: 100_001, max: 1_000_000 },
] as const;

const FEATURED_TLDS = ['', 'com', 'org', 'net', 'io', 'dev', 'ai', 'edu', 'gov', 'co.uk'];

interface TopMillionBrowserProps {
  savedUrls: Set<string>;
  onSaveEntry: (entry: DirectoryEntry) => void;
  onPreviewEntry: (entry: DirectoryEntry) => void;
}

export function TopMillionBrowser({
  savedUrls,
  onSaveEntry,
  onPreviewEntry,
}: TopMillionBrowserProps) {
  const [stats, setStats] = useState<DirectoryStats | null>(null);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedTld, setSelectedTld] = useState('');
  const [tierId, setTierId] = useState<(typeof RANK_TIERS)[number]['id']>('all');
  const [page, setPage] = useState(1);
  const [isShuffled, setIsShuffled] = useState(false);

  const [items, setItems] = useState<DirectoryEntry[]>([]);
  const [totalMatches, setTotalMatches] = useState(0);
  const [totalSites, setTotalSites] = useState(1_000_000);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const pageSize = 36;
  const activeTier = RANK_TIERS.find((t) => t.id === tierId) ?? RANK_TIERS[0];

  // Fetch directory summary stats once
  useEffect(() => {
    fetch('/api/directory/stats')
      .then((res) => res.json())
      .then((data: DirectoryStats) => {
        if (typeof data.totalSites === 'number') {
          setStats(data);
          setTotalSites(data.totalSites);
        }
      })
      .catch(() => {});
  }, []);

  // Debounce search query
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query.trim());
      setPage(1);
      setIsShuffled(false);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [query]);

  // Fetch matching slice from 1M index
  useEffect(() => {
    if (isShuffled) return;
    let cancelled = false;
    async function load() {
      setIsLoading(true);
      setError('');
      try {
        const params = new URLSearchParams({
          page: String(page),
          limit: String(pageSize),
          minRank: String(activeTier.min),
          maxRank: String(activeTier.max),
        });
        if (debouncedQuery) params.set('q', debouncedQuery);
        if (selectedTld) params.set('tld', selectedTld);

        const res = await fetch(`/api/directory?${params.toString()}`);
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Could not load websites.');
        }
        if (cancelled) return;
        const payload = data as DirectoryResponse;
        setItems(payload.items);
        setTotalMatches(payload.totalMatches);
        setTotalSites(payload.totalSites);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to search index.');
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [debouncedQuery, selectedTld, activeTier.min, activeTier.max, page, isShuffled]);

  async function handleShuffle() {
    setIsShuffled(true);
    setIsLoading(true);
    setError('');
    try {
      const res = await fetch(`/api/directory/random?count=24&maxRank=${activeTier.max}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Shuffle failed.');
      setItems(Array.isArray(data.items) ? data.items : []);
      setTotalMatches(Array.isArray(data.items) ? data.items.length : 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Shuffle failed.');
    } finally {
      setIsLoading(false);
    }
  }

  const totalPages = Math.max(1, Math.ceil(totalMatches / pageSize));
  const tldOptions = stats?.topTlds?.length
    ? ['', ...stats.topTlds.slice(0, 8).map((t) => t.tld)]
    : FEATURED_TLDS;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Search + Shuffle Controls */}
      <div className="flex flex-col md:flex-row gap-3">
        <div className="flex-1 glass-panel rounded-2xl px-4 py-2 flex items-center gap-3 focus-within:border-sky-400/60 transition-colors">
          <Search className="w-4 h-4 text-sky-500 shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${totalSites.toLocaleString()} domains (e.g. nasa, github, stanford, .ai)…`}
            aria-label="Search one million websites"
            className="w-full min-h-[38px] bg-transparent text-sm sm:text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear index search"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => void handleShuffle()}
          className="min-h-[48px] px-5 rounded-2xl glass-panel hover:border-sky-400/60 text-sm font-medium inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
        >
          <Shuffle className="w-4 h-4 text-sky-500" />
          Shuffle 24
        </button>
      </div>

      {/* Rank Tiers & TLD Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-900/75 overflow-x-auto no-scrollbar">
          {RANK_TIERS.map((tier) => (
            <button
              key={tier.id}
              type="button"
              onClick={() => {
                setTierId(tier.id);
                setPage(1);
                setIsShuffled(false);
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                tierId === tier.id && !isShuffled
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tier.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {tldOptions.map((tld) => {
            const label = tld ? `.${tld}` : 'All TLDs';
            const active = selectedTld === tld && !isShuffled;
            return (
              <button
                key={label}
                type="button"
                onClick={() => {
                  setSelectedTld(tld);
                  setPage(1);
                  setIsShuffled(false);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-mono transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                  active
                    ? 'bg-sky-500/15 border-sky-400/60 text-sky-700 dark:text-sky-300'
                    : 'border-slate-200/80 dark:border-slate-800/80 text-slate-600 dark:text-slate-400 hover:border-sky-400/40'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Count Line */}
      <div className="flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
        <p className="tabular-nums">
          {isShuffled ? (
            <>Showing 24 random sites from the {totalSites.toLocaleString()} index</>
          ) : (
            <>
              <span className="font-mono font-medium text-sky-600 dark:text-sky-400">
                {totalMatches.toLocaleString()}
              </span>{' '}
              matching websites · Page{' '}
              <span className="font-mono">
                {page.toLocaleString()} / {totalPages.toLocaleString()}
              </span>
            </>
          )}
        </p>
        {isShuffled && (
          <button
            type="button"
            onClick={() => {
              setIsShuffled(false);
              setPage(1);
            }}
            className="text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
          >
            Back to ranked list
          </button>
        )}
      </div>

      {error && (
        <div className="glass-panel rounded-2xl px-5 py-4 text-sm text-rose-700 dark:text-rose-300 border-rose-500/30">
          {error}
        </div>
      )}

      {isLoading ? (
        <div className="py-16 flex items-center justify-center gap-3 text-sm text-slate-500">
          <Loader2 className="w-5 h-5 animate-spin text-sky-500" />
          Scanning {totalSites.toLocaleString()} domains…
        </div>
      ) : items.length === 0 ? (
        <div className="glass-panel rounded-3xl p-10 text-center space-y-2">
          <p className="font-display text-lg font-semibold">No websites matched that filter</p>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Try clearing your search text or selecting All TLDs.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((entry) => {
            const color = getDomainCoverColor(entry.domain);
            const isSaved = savedUrls.has(entry.url);
            return (
              <div
                key={`${entry.rank}-${entry.domain}`}
                className="group glass-panel rounded-2xl p-4 flex items-center gap-3.5 hover:border-sky-400/50 transition-all"
              >
                <button
                  type="button"
                  onClick={() => onPreviewEntry(entry)}
                  className="flex items-center gap-3.5 min-w-0 flex-1 text-left cursor-pointer"
                >
                  <span
                    aria-hidden="true"
                    className="w-11 h-11 rounded-xl shrink-0 flex items-center justify-center font-display font-bold text-sm text-white"
                    style={{
                      background: `linear-gradient(135deg, ${color}, #0B1221)`,
                      boxShadow: `0 8px 20px -10px ${hexToRgba(color, 0.8)}`,
                    }}
                  >
                    {entry.domain.slice(0, 2).toUpperCase()}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-display font-semibold text-base text-slate-900 dark:text-slate-100 truncate group-hover:text-sky-600 dark:group-hover:text-sky-300 transition-colors">
                      {entry.domain}
                    </p>
                    <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                      #{entry.rank.toLocaleString()}
                      {entry.tld ? ` · .${entry.tld}` : ''}
                    </p>
                  </div>
                </button>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onSaveEntry(entry)}
                    aria-label={isSaved ? `Saved ${entry.domain}` : `Save ${entry.domain}`}
                    className={`min-h-[36px] min-w-[36px] rounded-xl flex items-center justify-center transition-colors cursor-pointer ${
                      isSaved
                        ? 'bg-sky-500/20 text-sky-600 dark:text-sky-300'
                        : 'text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <Bookmark className={`w-4 h-4 ${isSaved ? 'fill-current' : ''}`} />
                  </button>
                  {isSafeHttpUrl(entry.url) && (
                    <a
                      href={entry.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open ${entry.domain}`}
                      className="min-h-[36px] min-w-[36px] rounded-xl flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800/60 transition-colors"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Pagination Bar */}
      {!isShuffled && totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            type="button"
            disabled={page <= 1 || isLoading}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="min-h-[42px] px-4 rounded-xl glass-panel disabled:opacity-40 inline-flex items-center gap-1.5 text-sm font-medium cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
            Previous
          </button>
          <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
            {page.toLocaleString()} / {totalPages.toLocaleString()}
          </span>
          <button
            type="button"
            disabled={page >= totalPages || isLoading}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="min-h-[42px] px-4 rounded-xl glass-panel disabled:opacity-40 inline-flex items-center gap-1.5 text-sm font-medium cursor-pointer"
          >
            Next
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
