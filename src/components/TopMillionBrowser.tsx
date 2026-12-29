import { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  Loader2,
  Rows3,
  Search,
  Shuffle,
  X,
} from 'lucide-react';
import type {
  CollectionItem,
  DirectoryEntry,
  DirectoryResponse,
  DirectoryShelf,
  DirectoryShelvesResponse,
  DirectoryStats,
  LinkItem,
} from '../types/linksphere';
import { getDomainCoverColor } from '../lib/colors';
import { LinkCard } from './LinkCard';
import { CollectionCard } from './CollectionCard';

const RANK_TIERS = [
  { id: 'all', label: 'All 1M', min: 1, max: 1_000_000 },
  { id: '1k', label: 'Top 1K', min: 1, max: 1_000 },
  { id: '10k', label: '1K–10K', min: 1_001, max: 10_000 },
  { id: '100k', label: '10K–100K', min: 10_001, max: 100_000 },
  { id: '1m', label: '100K–1M', min: 100_001, max: 1_000_000 },
] as const;

const FEATURED_TLDS = ['', 'com', 'org', 'net', 'io', 'dev', 'ai', 'edu', 'gov', 'co.uk'];

const ACTIVITY_LABELS: Record<string, string> = {
  watch: 'Watch & Listen',
  connect: 'Chat & Connect',
  learn: 'Read & Learn',
  create: 'Use AI & Create',
  build: 'Code & Build',
  shop: 'Shop & Book',
  play: 'Play & Unwind',
  find: 'Search & Browse',
};

const ACTIVITY_DESCRIPTIONS: Record<string, string> = {
  watch: 'Stream videos, movies, live broadcasts, music, or podcasts here.',
  connect: 'Message people, join communities, follow creators, or discuss topics here.',
  learn: 'Read news, look up knowledge, study courses, or explore research here.',
  create: 'Write, design, brainstorm, or work with AI assistants and creative tools here.',
  build: 'Write code, ship apps, read developer docs, or manage cloud projects here.',
  shop: 'Buy products, manage stores, handle payments, or book travel here.',
  play: 'Play games, follow sports, check entertainment, or unwind here.',
  find: 'Search the web, open everyday portals, check weather, or navigate quickly here.',
};

const ACTIVITY_FILTER_OPTIONS = [
  { id: '', label: 'All activities' },
  { id: 'watch', label: 'Watch & Listen' },
  { id: 'connect', label: 'Chat & Connect' },
  { id: 'learn', label: 'Read & Learn' },
  { id: 'create', label: 'Use AI & Create' },
  { id: 'build', label: 'Code & Build' },
  { id: 'shop', label: 'Shop & Book' },
  { id: 'play', label: 'Play & Unwind' },
  { id: 'find', label: 'Search & Browse' },
] as const;

function formatDomainTitle(domain: string): string {
  const base = domain.replace(/^www\./i, '').split('.')[0] || domain;
  if (base.length <= 3) return base.toUpperCase();
  return base
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join(' ');
}

function entryToLinkItem(entry: DirectoryEntry, isSaved: boolean): LinkItem {
  const now = new Date().toISOString();
  const actLabel = entry.activity ? ACTIVITY_LABELS[entry.activity] : '';
  const actDesc = entry.activity ? ACTIVITY_DESCRIPTIONS[entry.activity] : '';
  const tags = [
    actLabel || (entry.tld ? `.${entry.tld}` : 'Web'),
    `#${entry.rank.toLocaleString()}`,
    entry.tld ? `.${entry.tld}` : 'Web',
  ].slice(0, 3);

  return {
    id: `idx_${entry.rank}_${entry.domain}`,
    url: entry.url,
    domain: entry.domain,
    title: formatDomainTitle(entry.domain),
    description: actDesc
      ? `${actDesc} Global rank #${entry.rank.toLocaleString()}.`
      : `Global rank #${entry.rank.toLocaleString()} website indexed from your directory. Tap to preview, summarize, or save.`,
    coverColor: getDomainCoverColor(entry.domain),
    topicTags: tags,
    collectionIds: [],
    isSaved,
    createdAt: now,
    updatedAt: now,
  };
}

function shelfToCollectionItem(shelf: DirectoryShelf, groupMode: 'intent' | 'domain'): CollectionItem {
  const now = new Date().toISOString();
  return {
    id: `shelf_${groupMode}_${shelf.id}`,
    name: groupMode === 'domain' && shelf.tld ? `.${shelf.tld} — ${shelf.title}` : shelf.title,
    description: shelf.description,
    accentColor: shelf.accentColor,
    isSuggested: false,
    createdAt: now,
    updatedAt: now,
  };
}

interface TopMillionBrowserProps {
  savedUrls: Set<string>;
  customCovers?: Record<string, string>;
  onSaveEntry: (entry: DirectoryEntry) => void;
  onPreviewEntry: (entry: DirectoryEntry) => void;
}

export function TopMillionBrowser({
  savedUrls,
  customCovers = {},
  onSaveEntry,
  onPreviewEntry,
}: TopMillionBrowserProps) {
  const [stats, setStats] = useState<DirectoryStats | null>(null);
  const [groupMode, setGroupMode] = useState<'intent' | 'domain'>('intent');
  const [shelvesCache, setShelvesCache] = useState<Partial<Record<'intent' | 'domain', DirectoryShelf[]>>>({});
  const [shelvesLoading, setShelvesLoading] = useState(true);
  const [shelvesError, setShelvesError] = useState('');

  const [viewMode, setViewMode] = useState<'shelves' | 'grid'>('shelves');
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedActivity, setSelectedActivity] = useState('');
  const [selectedTld, setSelectedTld] = useState('');
  const [tierId, setTierId] = useState<(typeof RANK_TIERS)[number]['id']>('all');
  const [sortBy, setSortBy] = useState<'domain' | 'rank'>('domain');
  const [page, setPage] = useState(1);
  const [isShuffled, setIsShuffled] = useState(false);

  const [items, setItems] = useState<DirectoryEntry[]>([]);
  const [totalMatches, setTotalMatches] = useState(0);
  const [totalSites, setTotalSites] = useState(1_000_000);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');

  const collectionsRowRef = useRef<HTMLDivElement | null>(null);
  const shelfRowRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const pageSize = 30;
  const activeTier = RANK_TIERS.find((t) => t.id === tierId) ?? RANK_TIERS[0];
  const shelves = shelvesCache[groupMode] || [];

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

  // Fetch shelves for the active grouping mode ('intent' or 'domain'), cached client-side
  useEffect(() => {
    if (shelvesCache[groupMode]) {
      setShelvesLoading(false);
      return;
    }
    let cancelled = false;
    setShelvesLoading(true);
    setShelvesError('');
    fetch(`/api/directory/shelves?group=${groupMode}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not load shelves.');
        return data as DirectoryShelvesResponse;
      })
      .then((data) => {
        if (cancelled) return;
        if (typeof data.totalSites === 'number') setTotalSites(data.totalSites);
        setShelvesCache((prev) => ({
          ...prev,
          [groupMode]: Array.isArray(data.shelves) ? data.shelves : [],
        }));
      })
      .catch((err) => {
        if (!cancelled) {
          setShelvesError(err instanceof Error ? err.message : 'Unable to load shelves.');
        }
      })
      .finally(() => {
        if (!cancelled) setShelvesLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [groupMode, shelvesCache]);

  // Debounce search query; typing automatically switches to grid results
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const trimmed = query.trim();
      setDebouncedQuery(trimmed);
      setPage(1);
      setIsShuffled(false);
      if (trimmed) {
        setViewMode('grid');
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [query]);

  // Fetch matching slice from 1M index when in grid mode
  useEffect(() => {
    if (viewMode !== 'grid' || isShuffled) return;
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
          sort: sortBy,
        });
        if (debouncedQuery) params.set('q', debouncedQuery);
        if (selectedTld) params.set('tld', selectedTld);
        if (selectedActivity) params.set('activity', selectedActivity);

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
  }, [viewMode, debouncedQuery, selectedTld, selectedActivity, activeTier.min, activeTier.max, page, isShuffled, sortBy]);

  async function handleShuffle() {
    setViewMode('grid');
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

  function openShelfGrid(shelf: DirectoryShelf) {
    setQuery('');
    setDebouncedQuery('');
    setTierId('all');
    setSortBy(groupMode === 'intent' ? 'rank' : 'domain');
    if (groupMode === 'intent') {
      setSelectedActivity(shelf.id);
      setSelectedTld('');
    } else {
      setSelectedTld(shelf.tld || shelf.id);
      setSelectedActivity('');
    }
    setPage(1);
    setIsShuffled(false);
    setViewMode('grid');
  }

  function scrollRow(el: HTMLDivElement | null, direction: 'left' | 'right') {
    if (!el) return;
    el.scrollBy({ left: direction === 'left' ? -380 : 380, behavior: 'smooth' });
  }

  const totalPages = Math.max(1, Math.ceil(totalMatches / pageSize));
  const tldOptions = stats?.topTlds?.length
    ? Array.from(new Set(['', ...stats.topTlds.slice(0, 8).map((t) => t.tld), 'io', 'dev', 'ai', 'edu', 'gov']))
    : FEATURED_TLDS;

  return (
    <div className="space-y-8 animate-fade-in">
      {/* Search + Grouping + View Toggle + Shuffle Controls */}
      <div className="flex flex-col xl:flex-row gap-3">
        <div className="flex-1 glass-panel rounded-2xl px-4 py-2 flex items-center gap-3 focus-within:border-sky-400/60 transition-colors">
          <Search className="w-4 h-4 text-sky-500 shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${totalSites.toLocaleString()} domains (e.g. youtube, github, nasa, .ai)…`}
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

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Group mode toggle: By activity ("What does the user do here?") vs By domain */}
          {viewMode === 'shelves' && (
            <div className="flex items-center gap-1 p-1 rounded-2xl bg-slate-200/70 dark:bg-slate-900/75">
              {([
                { id: 'intent', label: 'By activity' },
                { id: 'domain', label: 'By domain' },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setGroupMode(opt.id)}
                  className={`min-h-[38px] px-3.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    groupMode === opt.id
                      ? 'bg-sky-500 text-slate-950'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          {/* View mode toggle: Shelves vs Full 1M Grid */}
          <div className="flex items-center gap-1 p-1 rounded-2xl bg-slate-200/70 dark:bg-slate-900/75">
            <button
              type="button"
              onClick={() => {
                setViewMode('shelves');
                setIsShuffled(false);
              }}
              className={`min-h-[38px] px-3.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'shelves'
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Rows3 className="w-3.5 h-3.5" />
              Shelves
            </button>
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              className={`min-h-[38px] px-3.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                viewMode === 'grid'
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              All 1M grid
            </button>
          </div>

          {viewMode === 'grid' && (
            <div className="flex items-center gap-1 p-1 rounded-2xl bg-slate-200/70 dark:bg-slate-900/75">
              {([
                { id: 'rank', label: 'Popular' },
                { id: 'domain', label: 'Domain A–Z' },
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setSortBy(opt.id);
                    setPage(1);
                    setIsShuffled(false);
                  }}
                  className={`min-h-[38px] px-3.5 rounded-xl text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    sortBy === opt.id && !isShuffled
                      ? 'bg-sky-500 text-slate-950'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleShuffle()}
            className="min-h-[48px] px-4 rounded-2xl glass-panel hover:border-sky-400/60 text-sm font-medium inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <Shuffle className="w-4 h-4 text-sky-500" />
            Shuffle
          </button>
        </div>
      </div>

      {/* Activity Quick Filters ("What does the user do here?") */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        {ACTIVITY_FILTER_OPTIONS.map((act) => {
          const active = viewMode === 'grid' && selectedActivity === act.id && !isShuffled;
          return (
            <button
              key={act.label}
              type="button"
              onClick={() => {
                setSelectedActivity(act.id);
                setSelectedTld('');
                setSortBy(act.id ? 'rank' : sortBy);
                setPage(1);
                setIsShuffled(false);
                setViewMode('grid');
              }}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border ${
                active
                  ? 'bg-sky-500/15 border-sky-400/60 text-sky-700 dark:text-sky-300'
                  : 'border-slate-200/80 dark:border-slate-800/80 text-slate-600 dark:text-slate-400 hover:border-sky-400/40'
              }`}
            >
              {act.label}
            </button>
          );
        })}
      </div>

      {/* Rank Tiers & TLD Quick Filters (visible in Grid mode or Domain mode) */}
      {(viewMode === 'grid' || groupMode === 'domain') && (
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
                  setViewMode('grid');
                }}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  viewMode === 'grid' && tierId === tier.id && !isShuffled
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
              const active = viewMode === 'grid' && selectedTld === tld && !isShuffled;
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => {
                    setSelectedTld(tld);
                    setPage(1);
                    setIsShuffled(false);
                    setViewMode('grid');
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
      )}

      {/* SHELVES VIEW (Sample-Style Horizontal Carousels) */}
      {viewMode === 'shelves' ? (
        <div className="space-y-12">
          {shelvesError && (
            <div className="glass-panel rounded-2xl px-5 py-4 text-sm text-rose-700 dark:text-rose-300 border-rose-500/30">
              {shelvesError}
            </div>
          )}

          {shelvesLoading ? (
            <div className="py-16 flex items-center justify-center gap-3 text-sm text-slate-500">
              <Loader2 className="w-5 h-5 animate-spin text-sky-500" />
              {groupMode === 'intent'
                ? `Sorting ${totalSites.toLocaleString()} sites by what you do there…`
                : `Organizing ${totalSites.toLocaleString()} domains into shelves…`}
            </div>
          ) : (
            <>
              {/* Collections Overview Carousel */}
              {shelves.length > 0 && (
                <section className="space-y-4">
                  <div className="flex items-end justify-between gap-4">
                    <div>
                      <h3 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                        {groupMode === 'intent' ? 'What do you want to do?' : 'Domain collections'}
                      </h3>
                      <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5 tabular-nums">
                        {groupMode === 'intent'
                          ? `${shelves.length} activities organizing ${totalSites.toLocaleString()} websites by purpose`
                          : `${shelves.length} domain families spanning ${totalSites.toLocaleString()} websites`}
                      </p>
                    </div>
                    <div className="hidden sm:flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => scrollRow(collectionsRowRef.current, 'left')}
                        aria-label="Scroll collections left"
                        className="min-h-[40px] min-w-[40px] rounded-xl glass-panel flex items-center justify-center hover:border-sky-400/50 transition-colors cursor-pointer"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => scrollRow(collectionsRowRef.current, 'right')}
                        aria-label="Scroll collections right"
                        className="min-h-[40px] min-w-[40px] rounded-xl glass-panel flex items-center justify-center hover:border-sky-400/50 transition-colors cursor-pointer"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div
                    ref={collectionsRowRef}
                    className="flex gap-5 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-2 -mx-4 px-4 sm:mx-0 sm:px-0"
                  >
                    {shelves.map((shelf) => (
                      <CollectionCard
                        key={`${groupMode}-${shelf.id}`}
                        collection={shelfToCollectionItem(shelf, groupMode)}
                        linkCount={shelf.totalCount}
                        onSelect={() => openShelfGrid(shelf)}
                        layout="carousel"
                      />
                    ))}
                  </div>
                </section>
              )}

              {/* One Horizontal Screenshot-Window Carousel Shelf per Activity or Domain */}
              {shelves.map((shelf) => (
                <section key={`${groupMode}-${shelf.id}`} className="space-y-4">
                  <div className="flex items-end justify-between gap-4">
                    <div className="min-w-0">
                      <h3 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white truncate">
                        {groupMode === 'domain' && shelf.tld ? `.${shelf.tld} — ${shelf.title}` : shelf.title}
                      </h3>
                      <p className="text-sm text-slate-600 dark:text-slate-400 mt-0.5 tabular-nums">
                        {shelf.totalCount.toLocaleString()} websites · {shelf.description}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <button
                        type="button"
                        onClick={() => openShelfGrid(shelf)}
                        className="text-xs sm:text-sm font-medium text-sky-600 dark:text-sky-400 hover:underline cursor-pointer whitespace-nowrap"
                      >
                        {groupMode === 'domain' && shelf.tld ? `See all .${shelf.tld}` : 'See all'}
                      </button>
                      <div className="hidden sm:flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => scrollRow(shelfRowRefs.current[`${groupMode}-${shelf.id}`] ?? null, 'left')}
                          aria-label={`Scroll ${shelf.title} left`}
                          className="min-h-[40px] min-w-[40px] rounded-xl glass-panel flex items-center justify-center hover:border-sky-400/50 transition-colors cursor-pointer"
                        >
                          <ChevronLeft className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => scrollRow(shelfRowRefs.current[`${groupMode}-${shelf.id}`] ?? null, 'right')}
                          aria-label={`Scroll ${shelf.title} right`}
                          className="min-h-[40px] min-w-[40px] rounded-xl glass-panel flex items-center justify-center hover:border-sky-400/50 transition-colors cursor-pointer"
                        >
                          <ChevronRight className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>

                  <div
                    ref={(el) => {
                      shelfRowRefs.current[`${groupMode}-${shelf.id}`] = el;
                    }}
                    className="flex gap-5 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-2 -mx-4 px-4 sm:mx-0 sm:px-0"
                  >
                    {shelf.items.map((entry) => {
                      const cardItem = entryToLinkItem(entry, savedUrls.has(entry.url));
                      const coverId = cardItem.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
                      return (
                        <LinkCard
                          key={`${shelf.id}-${entry.rank}-${entry.domain}`}
                          link={cardItem}
                          customCoverUrl={customCovers[coverId] || customCovers[cardItem.id]}
                          onSelect={() => onPreviewEntry(entry)}
                          onToggleSave={() => onSaveEntry(entry)}
                          layout="carousel"
                        />
                      );
                    })}
                  </div>
                </section>
              ))}
            </>
          )}
        </div>
      ) : (
        /* FULL 1M SEARCHABLE & PAGINATED GRID VIEW */
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400">
            <p className="tabular-nums">
              {isShuffled ? (
                <>Showing 24 random sites sorted by domain from the {totalSites.toLocaleString()} index</>
              ) : (
                <>
                  <span className="font-mono font-medium text-sky-600 dark:text-sky-400">
                    {totalMatches.toLocaleString()}
                  </span>{' '}
                  {selectedActivity ? `${ACTIVITY_LABELS[selectedActivity] || selectedActivity} ` : ''}
                  {selectedTld ? `.${selectedTld} ` : ''}websites · Sorted by{' '}
                  {sortBy === 'domain' ? 'domain (A–Z)' : 'popularity'} · Page{' '}
                  <span className="font-mono">
                    {page.toLocaleString()} / {totalPages.toLocaleString()}
                  </span>
                </>
              )}
            </p>
            <div className="flex items-center gap-3">
              {selectedActivity && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedActivity('');
                    setPage(1);
                  }}
                  className="text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                >
                  Clear activity filter
                </button>
              )}
              {selectedTld && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedTld('');
                    setPage(1);
                  }}
                  className="text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
                >
                  Clear .{selectedTld} filter
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setIsShuffled(false);
                  setViewMode('shelves');
                }}
                className="text-sky-600 dark:text-sky-400 hover:underline cursor-pointer"
              >
                Back to shelves
              </button>
            </div>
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
                Try clearing your search text or selecting All activities.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {items.map((entry) => {
                const cardItem = entryToLinkItem(entry, savedUrls.has(entry.url));
                const coverId = cardItem.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
                return (
                  <LinkCard
                    key={`${entry.rank}-${entry.domain}`}
                    link={cardItem}
                    customCoverUrl={customCovers[coverId] || customCovers[cardItem.id]}
                    onSelect={() => onPreviewEntry(entry)}
                    onToggleSave={() => onSaveEntry(entry)}
                    layout="grid"
                  />
                );
              })}
            </div>
          )}

          {/* Pagination & Jump-to-Rank Bar */}
          {!isShuffled && totalPages > 1 && (
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
              <div className="flex items-center gap-3">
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

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const input = e.currentTarget.elements.namedItem('jumpRank') as HTMLInputElement | null;
                  const raw = Number((input?.value || '').replace(/,/g, '').trim());
                  if (!Number.isFinite(raw) || raw < 1) return;
                  const targetPage = Math.min(totalPages, Math.max(1, Math.ceil(raw / pageSize)));
                  setIsShuffled(false);
                  setPage(targetPage);
                  if (input) input.value = '';
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  type="number"
                  name="jumpRank"
                  min={1}
                  max={totalMatches}
                  placeholder="Jump to #…"
                  aria-label="Jump to website rank"
                  className="w-28 min-h-[40px] px-3 rounded-xl glass-panel text-xs font-mono text-slate-900 dark:text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400/60"
                />
                <button
                  type="submit"
                  className="min-h-[40px] px-3 rounded-xl border border-slate-300/80 dark:border-slate-700/80 text-xs font-medium text-slate-700 dark:text-slate-300 hover:border-sky-400/60 cursor-pointer"
                >
                  Go
                </button>
              </form>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
