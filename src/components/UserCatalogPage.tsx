import { useMemo, useState } from 'react';
import { ExternalLink, LogIn, Search, Shield, Star, X } from 'lucide-react';
import type { CatalogLink, LinkItem } from '../types/linksphere';
import { catalogLinkToLinkItem, getAverageRating } from '../lib/catalogStore';
import { isSafeHttpUrl } from '../lib/colors';
import { CoverVisual } from './CoverVisual';
import { StarRating } from './StarRating';

type SortKey = 'domain' | 'top' | 'newest' | 'popular';

interface UserCatalogPageProps {
  catalogLinks: CatalogLink[];
  myRatings: Record<string, number>;
  customCovers: Record<string, string>;
  isLoading: boolean;
  isSignedIn: boolean;
  isAdmin: boolean;
  onSelectLink: (link: LinkItem) => void;
  onQuickRate: (item: CatalogLink, score: number) => void;
  onRequestSignIn: () => void;
  onOpenAdminPage: () => void;
}

export function UserCatalogPage({
  catalogLinks,
  myRatings,
  customCovers,
  isLoading,
  isSignedIn,
  isAdmin,
  onSelectLink,
  onQuickRate,
  onRequestSignIn,
  onOpenAdminPage,
}: UserCatalogPageProps) {
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortKey>('domain');
  const [selectedTag, setSelectedTag] = useState('All');

  const tags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of catalogLinks) {
      for (const tag of item.topicTags) {
        const clean = tag.trim();
        if (!clean) continue;
        counts.set(clean, (counts.get(clean) || 0) + 1);
      }
    }
    const sorted = Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([tag]) => tag);
    return ['All', ...sorted];
  }, [catalogLinks]);

  const filteredLinks = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = catalogLinks.filter((item) => {
      if (selectedTag !== 'All' && !item.topicTags.some((t) => t.toLowerCase() === selectedTag.toLowerCase())) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.domain.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.topicTags.some((t) => t.toLowerCase().includes(q))
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'domain') {
        const d = a.domain.localeCompare(b.domain);
        if (d !== 0) return d;
        return a.title.localeCompare(b.title);
      }
      if (sortBy === 'top') {
        const avgDiff = getAverageRating(b.ratingSum, b.ratingCount) - getAverageRating(a.ratingSum, a.ratingCount);
        if (avgDiff !== 0) return avgDiff;
        return b.ratingCount - a.ratingCount;
      }
      if (sortBy === 'popular') {
        if (b.ratingCount !== a.ratingCount) return b.ratingCount - a.ratingCount;
        return getAverageRating(b.ratingSum, b.ratingCount) - getAverageRating(a.ratingSum, a.ratingCount);
      }
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [catalogLinks, query, selectedTag, sortBy]);

  const totalRatings = useMemo(
    () => catalogLinks.reduce((sum, item) => sum + item.ratingCount, 0),
    [catalogLinks],
  );

  return (
    <div className="space-y-8 animate-fade-in">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-2 max-w-2xl">
          <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-white leading-[1.08]">
            Explore & Rate Links
          </h1>
          <p className="text-base text-slate-600 dark:text-slate-400">
            Browse every website published by the admin, visit any destination, and share your 1–5 star rating.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {!isSignedIn && (
            <button
              type="button"
              onClick={onRequestSignIn}
              className="min-h-[42px] px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs sm:text-sm inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <LogIn className="w-4 h-4" />
              Sign in to rate
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={onOpenAdminPage}
              className="min-h-[42px] px-4 rounded-xl glass-panel hover:border-sky-400/60 text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Shield className="w-4 h-4 text-sky-500" />
              Manage links
            </button>
          )}
        </div>
      </div>

      {/* Summary Metrics Line */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs sm:text-sm text-slate-600 dark:text-slate-400 tabular-nums">
        <span>
          <strong className="font-mono text-slate-900 dark:text-white">{catalogLinks.length}</strong> published links
        </span>
        <span aria-hidden="true">·</span>
        <span className="inline-flex items-center gap-1.5">
          <Star className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
          <strong className="font-mono text-slate-900 dark:text-white">{totalRatings}</strong> community ratings
        </span>
        <span aria-hidden="true">·</span>
        <span>View & rate only</span>
      </div>

      {/* Search + Sort Bar */}
      <div className="flex flex-col md:flex-row gap-3">
        <div className="flex-1 glass-panel rounded-2xl px-4 py-2 flex items-center gap-3 focus-within:border-sky-400/60 transition-colors">
          <Search className="w-4 h-4 text-sky-500 shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search published links by title, domain, or topic…"
            aria-label="Search published links"
            className="w-full min-h-[38px] bg-transparent text-sm sm:text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 p-1 rounded-2xl bg-slate-200/70 dark:bg-slate-900/75 self-start md:self-auto shrink-0">
          {([
            { id: 'domain', label: 'Domain A–Z' },
            { id: 'top', label: 'Top rated' },
            { id: 'newest', label: 'Newest' },
            { id: 'popular', label: 'Most rated' },
          ] as Array<{ id: SortKey; label: string }>).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setSortBy(opt.id)}
              className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
                sortBy === opt.id
                  ? 'bg-sky-500 text-slate-950'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Topic Filter Bar */}
      {tags.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {tags.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => setSelectedTag(tag)}
              className={`min-h-[38px] px-4 rounded-xl text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                selectedTag === tag
                  ? 'bg-sky-500 text-slate-950'
                  : 'glass-panel text-slate-700 dark:text-slate-300 hover:border-sky-400/50'
              }`}
            >
              {tag}
            </button>
          ))}
        </div>
      )}

      {/* Published Link Cards Grid */}
      {isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {[0, 1, 2].map((n) => (
            <div key={n} className="rounded-3xl glass-panel overflow-hidden animate-pulse">
              <div className="h-48 bg-slate-300/40 dark:bg-slate-800/50" />
              <div className="p-5 space-y-3">
                <div className="h-4 w-3/4 rounded bg-slate-300/40 dark:bg-slate-800/50" />
                <div className="h-3 w-1/2 rounded bg-slate-300/40 dark:bg-slate-800/50" />
              </div>
            </div>
          ))}
        </div>
      ) : filteredLinks.length === 0 ? (
        <div className="glass-panel rounded-3xl p-12 text-center space-y-4">
          <p className="font-display text-2xl font-semibold text-slate-900 dark:text-white">
            {catalogLinks.length === 0 ? 'No links published yet' : 'No links match that filter'}
          </p>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
            {catalogLinks.length === 0
              ? 'Only the admin can add new links to the shared catalog. Check back soon as new destinations are published.'
              : 'Try clearing your search or choosing another topic.'}
          </p>
          {catalogLinks.length === 0 && isAdmin && (
            <button
              type="button"
              onClick={onOpenAdminPage}
              className="min-h-[44px] px-5 rounded-2xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm inline-flex items-center gap-2 cursor-pointer"
            >
              <Shield className="w-4 h-4" />
              Go to Admin Page to add links
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredLinks.map((item) => {
            const avg = getAverageRating(item.ratingSum, item.ratingCount);
            const myScore = myRatings[item.id] || 0;
            const linkObj = catalogLinkToLinkItem(item, false);
            return (
              <article
                key={item.id}
                className="group relative rounded-3xl overflow-hidden glass-panel flex flex-col transition-transform duration-200 ease-out hover:-translate-y-0.5 focus-within:ring-2 focus-within:ring-sky-400/60"
              >
                <button
                  type="button"
                  onClick={() => onSelectLink(linkObj)}
                  className="w-full text-left block cursor-pointer focus:outline-none flex-1"
                >
                  <div className="relative h-48 sm:h-52 w-full overflow-hidden">
                    <CoverVisual
                      color={item.coverColor}
                      imageKey={item.coverImageKey}
                      customDataUrl={customCovers[item.id]}
                      url={item.url}
                      title={item.title}
                      domain={item.domain}
                      className="w-full h-full"
                    />
                    <div className="absolute bottom-3.5 left-4 right-4">
                      <p className="font-mono text-[11px] text-white/80 truncate">{item.domain}</p>
                      <h3 className="font-display text-lg sm:text-xl font-semibold text-white leading-snug tracking-tight line-clamp-2 mt-0.5">
                        {item.title}
                      </h3>
                    </div>
                  </div>

                  <div className="p-4 sm:p-5 space-y-2.5">
                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-2 min-h-[42px]">
                      {item.description || `Explore ${item.domain}.`}
                    </p>
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <StarRating value={avg} count={item.ratingCount} size="sm" />
                      <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                        {item.topicTags.slice(0, 2).map((tag, idx) => (
                          <span key={`${tag}-${idx}`} className="flex items-center gap-1.5">
                            {idx > 0 && <span aria-hidden="true">·</span>}
                            <span>{tag}</span>
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </button>

                {/* Visit + Quick Star Rating Footer */}
                <div className="px-4 sm:px-5 py-3 border-t border-slate-200/70 dark:border-slate-800/70 flex items-center justify-between gap-3 bg-white/30 dark:bg-slate-950/30">
                  <div className="flex flex-col">
                    <span className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 leading-none mb-1">
                      {myScore > 0 ? `Your rating: ${myScore}/5` : 'Rate this link'}
                    </span>
                    <StarRating
                      value={myScore}
                      interactive
                      size="sm"
                      showSummary={false}
                      onRate={(score) => onQuickRate(item, score)}
                    />
                  </div>

                  {isSafeHttpUrl(item.url) && (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[38px] px-4 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                    >
                      Visit
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
