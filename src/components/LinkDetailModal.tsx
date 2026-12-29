import { useState } from 'react';
import {
  Bookmark,
  Brain,
  Check,
  ExternalLink,
  FolderPlus,
  Globe,
  Loader2,
  MessageSquare,
  Palette,
  Share2,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type { Citation, CollectionItem, GeminiMode, LinkItem } from '../types/linksphere';
import { isSafeHttpUrl } from '../lib/colors';
import { CoverVisual } from './CoverVisual';
import { CoverStudio } from './CoverStudio';

type DetailTab = 'overview' | 'fast' | 'thinking' | 'search' | 'cover';

interface LinkDetailModalProps {
  link: LinkItem;
  collections: CollectionItem[];
  customCoverUrl?: string;
  onClose: () => void;
  onToggleSave: (link: LinkItem) => void;
  onToggleCollection: (link: LinkItem, collectionId: string) => void;
  onUpdateAiSummary: (link: LinkItem, summary: string, tags: string[]) => void;
  onApplyCustomCover: (linkId: string, dataUrl: string, color: string) => void;
  onAskAiAboutLink: (link: LinkItem, mode?: GeminiMode) => void;
  onDeleteLink?: (link: LinkItem) => void;
  onShareFeedback: (message: string) => void;
}

export function LinkDetailModal({
  link,
  collections,
  customCoverUrl,
  onClose,
  onToggleSave,
  onToggleCollection,
  onUpdateAiSummary,
  onApplyCustomCover,
  onAskAiAboutLink,
  onDeleteLink,
  onShareFeedback,
}: LinkDetailModalProps) {
  const [activeTab, setActiveTab] = useState<DetailTab>('overview');
  const [showCollections, setShowCollections] = useState(false);

  const [fastLoading, setFastLoading] = useState(false);
  const [fastResult, setFastResult] = useState<{
    summary: string;
    takeaways: string[];
    suggestedTags: string[];
  } | null>(link.aiSummary ? { summary: link.aiSummary, takeaways: [], suggestedTags: [] } : null);

  const [thinkLoading, setThinkLoading] = useState(false);
  const [thinkResult, setThinkResult] = useState<{ text: string; thoughtSummary?: string } | null>(null);

  const [searchLoading, setSearchLoading] = useState(false);
  const [searchResult, setSearchResult] = useState<{ text: string; citations: Citation[] } | null>(null);

  const [aiError, setAiError] = useState('');

  async function runAnalysis(mode: 'fast' | 'search' | 'thinking') {
    setAiError('');
    if (mode === 'fast') setFastLoading(true);
    if (mode === 'search') setSearchLoading(true);
    if (mode === 'thinking') setThinkLoading(true);

    try {
      const response = await fetch('/api/gemini/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: link.url,
          title: link.title,
          domain: link.domain,
          description: link.description,
          mode,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Analysis failed.');
      }

      if (mode === 'fast') {
        const res = {
          summary: String(data.summary || ''),
          takeaways: Array.isArray(data.takeaways) ? data.takeaways : [],
          suggestedTags: Array.isArray(data.suggestedTags) ? data.suggestedTags : [],
        };
        setFastResult(res);
        if (res.summary) {
          onUpdateAiSummary(
            link,
            res.summary,
            res.suggestedTags.length ? res.suggestedTags : link.topicTags,
          );
        }
      } else if (mode === 'search') {
        setSearchResult({
          text: String(data.text || ''),
          citations: Array.isArray(data.citations) ? data.citations : [],
        });
      } else {
        setThinkResult({
          text: String(data.text || ''),
          thoughtSummary: typeof data.thoughtSummary === 'string' ? data.thoughtSummary : undefined,
        });
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Unable to reach Gemini right now.');
    } finally {
      if (mode === 'fast') setFastLoading(false);
      if (mode === 'search') setSearchLoading(false);
      if (mode === 'thinking') setThinkLoading(false);
    }
  }

  async function handleShare() {
    try {
      if (navigator.share) {
        await navigator.share({ title: link.title, text: link.description, url: link.url });
        onShareFeedback('Shared link');
        return;
      }
    } catch {
      // Fallback to clipboard copy if user dismissed share dialog or share unavailable
    }
    try {
      await navigator.clipboard.writeText(link.url);
      onShareFeedback('Link copied to clipboard');
    } catch {
      onShareFeedback('Select the URL bar to copy this link');
    }
  }

  function handleTabChange(tab: DetailTab) {
    setActiveTab(tab);
    setAiError('');
    if (tab === 'fast' && !fastResult && !fastLoading) {
      void runAnalysis('fast');
    } else if (tab === 'search' && !searchResult && !searchLoading) {
      void runAnalysis('search');
    } else if (tab === 'thinking' && !thinkResult && !thinkLoading) {
      void runAnalysis('thinking');
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={link.title}
      className="fixed inset-0 z-50 bg-[#F4F7FB] dark:bg-[#070B14] overflow-y-auto animate-fade-in"
    >
      {/* Hero Cover Header */}
      <div className="relative h-64 sm:h-80 lg:h-[340px] w-full overflow-hidden">
        <CoverVisual
          color={link.coverColor}
          imageKey={link.coverImageKey}
          customDataUrl={customCoverUrl}
          title={link.title}
          domain={link.domain}
          className="w-full h-full"
        />

        <div className="absolute top-0 left-0 right-0 p-4 sm:p-6 flex items-center justify-between max-w-6xl mx-auto">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close link preview"
            className="min-h-[44px] min-w-[44px] rounded-2xl bg-slate-950/55 backdrop-blur-md text-white hover:bg-slate-950/80 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          <button
            type="button"
            onClick={() => onAskAiAboutLink(link, 'search')}
            className="min-h-[44px] px-4 rounded-2xl bg-slate-950/55 backdrop-blur-md text-white hover:bg-slate-950/80 text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <MessageSquare className="w-4 h-4 text-sky-400" />
            Chat about this link
          </button>
        </div>

        <div className="absolute bottom-0 left-0 right-0 px-5 sm:px-8 pb-7 max-w-5xl mx-auto">
          <p className="font-mono text-xs sm:text-sm text-sky-300 mb-2 truncate">{link.domain}</p>
          <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-bold text-white tracking-tight leading-tight text-balance">
            {link.title}
          </h1>
          <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm text-white/80">
            {link.topicTags.map((tag, idx) => (
              <span key={`${tag}-${idx}`} className="flex items-center gap-2">
                {idx > 0 && <span aria-hidden="true">·</span>}
                <span>{tag}</span>
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Content Container */}
      <div className="max-w-5xl mx-auto px-5 sm:px-8 py-8 pb-24 space-y-8">
        {/* Primary Action Row */}
        <div className="flex flex-wrap items-center gap-3">
          {isSafeHttpUrl(link.url) && (
            <a
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[46px] px-6 rounded-2xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm inline-flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-4 h-4" />
              Open link
            </a>
          )}

          <button
            type="button"
            onClick={() => onToggleSave(link)}
            className={`min-h-[46px] px-5 rounded-2xl text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap border ${
              link.isSaved
                ? 'bg-sky-500/15 border-sky-400/50 text-sky-700 dark:text-sky-300'
                : 'border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-slate-800/60'
            }`}
          >
            <Bookmark className={`w-4 h-4 ${link.isSaved ? 'fill-current' : ''}`} />
            {link.isSaved ? 'Saved' : 'Save'}
          </button>

          <button
            type="button"
            onClick={() => void handleShare()}
            className="min-h-[46px] px-5 rounded-2xl border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-slate-800/60 text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Share2 className="w-4 h-4" />
            Share
          </button>

          <button
            type="button"
            onClick={() => setShowCollections((prev) => !prev)}
            className="min-h-[46px] px-5 rounded-2xl border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-slate-800/60 text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <FolderPlus className="w-4 h-4" />
            Collections
          </button>

          {onDeleteLink && !link.isSample && (
            <button
              type="button"
              onClick={() => {
                onDeleteLink(link);
                onClose();
              }}
              className="min-h-[46px] px-4 rounded-2xl text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap ml-auto"
            >
              <Trash2 className="w-4 h-4" />
              Remove
            </button>
          )}
        </div>

        {/* Assign to collections panel */}
        {showCollections && (
          <div className="glass-panel rounded-2xl p-4 sm:p-5 space-y-3 animate-sheet-up">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Assign this link to collections
            </p>
            <div className="flex flex-wrap gap-2">
              {collections.map((col) => {
                const active = link.collectionIds.includes(col.id);
                return (
                  <button
                    key={col.id}
                    type="button"
                    onClick={() => onToggleCollection(link, col.id)}
                    className={`min-h-[38px] px-3.5 rounded-xl text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer border ${
                      active
                        ? 'bg-sky-500/15 border-sky-400/60 text-sky-700 dark:text-sky-300'
                        : 'border-slate-300/80 dark:border-slate-700/80 text-slate-700 dark:text-slate-300 hover:border-sky-400/40'
                    }`}
                  >
                    {active && <Check className="w-3.5 h-3.5" />}
                    {col.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Inline Tools Segmented Tabs */}
        <div className="space-y-6">
          <div className="flex items-center gap-1 p-1.5 rounded-2xl bg-slate-200/70 dark:bg-slate-900/80 overflow-x-auto no-scrollbar">
            {[
              { id: 'overview' as DetailTab, label: 'Preview', icon: Globe },
              { id: 'fast' as DetailTab, label: 'Quick summary', icon: Zap },
              { id: 'thinking' as DetailTab, label: 'Deep analysis', icon: Brain },
              { id: 'search' as DetailTab, label: 'Web context', icon: ExternalLink },
              { id: 'cover' as DetailTab, label: 'Cover studio', icon: Palette },
            ].map(({ id, label, icon: Icon }) => {
              const isActive = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleTabChange(id)}
                  className={`min-h-[40px] px-4 rounded-xl text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-sky-300 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {label}
                </button>
              );
            })}
          </div>

          {aiError && (
            <div className="glass-panel rounded-2xl px-5 py-4 border-rose-500/30 text-sm text-rose-700 dark:text-rose-300">
              {aiError}
            </div>
          )}

          {activeTab === 'overview' && (
            <div className="glass-panel rounded-3xl p-6 sm:p-8 space-y-5">
              <div className="space-y-2">
                <h2 className="font-display text-xl font-semibold tracking-tight">About this link</h2>
                <p className="text-base text-slate-700 dark:text-slate-300 leading-relaxed max-w-3xl">
                  {link.description || `Collected from ${link.domain}. Run Quick summary or Deep analysis to pull key ideas and topic tags.`}
                </p>
              </div>
              <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800/80 space-y-2">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Address</p>
                <p className="font-mono text-xs sm:text-sm text-sky-700 dark:text-sky-300 break-all">
                  {link.url}
                </p>
              </div>
              {link.sourcePageUrl && (
                <div className="pt-2 space-y-1">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Collected from</p>
                  <p className="font-mono text-xs text-slate-600 dark:text-slate-400 break-all">
                    {link.sourcePageUrl}
                  </p>
                </div>
              )}
            </div>
          )}

          {activeTab === 'fast' && (
            <div className="glass-panel rounded-3xl p-6 sm:p-8 space-y-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-xl font-semibold tracking-tight">Quick summary</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Low-latency briefing · gemini-3.5-flash-lite
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void runAnalysis('fast')}
                  disabled={fastLoading}
                  className="text-xs font-medium px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-200/60 dark:hover:bg-slate-800/60 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {fastLoading ? 'Generating…' : 'Refresh'}
                </button>
              </div>

              {fastLoading ? (
                <div className="py-10 flex items-center justify-center gap-3 text-sm text-slate-500">
                  <Loader2 className="w-5 h-5 animate-spin text-sky-500" />
                  Summarizing link…
                </div>
              ) : fastResult ? (
                <div className="space-y-4">
                  <p className="text-base text-slate-800 dark:text-slate-200 leading-relaxed">
                    {fastResult.summary}
                  </p>
                  {fastResult.takeaways.length > 0 && (
                    <ul className="space-y-2 pt-2 border-t border-slate-200/70 dark:border-slate-800/70">
                      {fastResult.takeaways.map((item, i) => (
                        <li key={i} className="text-sm text-slate-700 dark:text-slate-300 flex gap-3">
                          <span className="font-mono text-xs text-sky-600 dark:text-sky-400 mt-0.5">
                            0{i + 1}.
                          </span>
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {fastResult.suggestedTags.length > 0 && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 pt-2">
                      Updated tags: {fastResult.suggestedTags.join(' · ')}
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-sm text-slate-500">Select Refresh to generate a quick summary.</p>
              )}
            </div>
          )}

          {activeTab === 'thinking' && (
            <div className="glass-panel rounded-3xl p-6 sm:p-8 space-y-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-xl font-semibold tracking-tight">Deep analysis</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    High reasoning depth · gemini-helium
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void runAnalysis('thinking')}
                  disabled={thinkLoading}
                  className="text-xs font-medium px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-200/60 dark:hover:bg-slate-800/60 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {thinkLoading ? 'Thinking…' : 'Analyze again'}
                </button>
              </div>

              {thinkLoading ? (
                <div className="py-10 flex items-center justify-center gap-3 text-sm text-slate-500">
                  <Loader2 className="w-5 h-5 animate-spin text-sky-500" />
                  Reasoning through this link…
                </div>
              ) : thinkResult ? (
                <div className="space-y-4">
                  {thinkResult.thoughtSummary && (
                    <details className="rounded-2xl bg-slate-200/50 dark:bg-slate-900/70 p-4 text-xs text-slate-600 dark:text-slate-400">
                      <summary className="cursor-pointer font-medium text-slate-800 dark:text-slate-200">
                        View reasoning summary
                      </summary>
                      <p className="mt-2 whitespace-pre-wrap leading-relaxed">
                        {thinkResult.thoughtSummary}
                      </p>
                    </details>
                  )}
                  <div className="text-sm sm:text-base text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                    {thinkResult.text}
                  </div>
                </div>
              ) : (
                <p className="text-sm text-slate-500">Select Analyze again to run high-thinking analysis.</p>
              )}
            </div>
          )}

          {activeTab === 'search' && (
            <div className="glass-panel rounded-3xl p-6 sm:p-8 space-y-5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-xl font-semibold tracking-tight">Live web context</h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Grounded with Google Search · gemini-helium
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void runAnalysis('search')}
                  disabled={searchLoading}
                  className="text-xs font-medium px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-200/60 dark:hover:bg-slate-800/60 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {searchLoading ? 'Searching…' : 'Search again'}
                </button>
              </div>

              {searchLoading ? (
                <div className="py-10 flex items-center justify-center gap-3 text-sm text-slate-500">
                  <Loader2 className="w-5 h-5 animate-spin text-sky-500" />
                  Checking live web sources…
                </div>
              ) : searchResult ? (
                <div className="space-y-5">
                  <div className="text-sm sm:text-base text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">
                    {searchResult.text}
                  </div>
                  {searchResult.citations.length > 0 && (
                    <div className="pt-4 border-t border-slate-200/70 dark:border-slate-800/70 space-y-2">
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Sources</p>
                      <ul className="space-y-1.5">
                        {searchResult.citations.map((src) => (
                          <li key={src.url}>
                            <a
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-2 text-xs sm:text-sm text-sky-700 dark:text-sky-300 hover:underline break-all"
                            >
                              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                              {src.title || src.url}
                            </a>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-sm text-slate-500">Select Search again to gather related web context.</p>
              )}
            </div>
          )}

          {activeTab === 'cover' && (
            <div className="glass-panel rounded-3xl p-6 sm:p-8 space-y-4">
              <div>
                <h2 className="font-display text-xl font-semibold tracking-tight">Cover studio</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Design a bespoke cover card and export in 1K, 2K, or 4K PNG resolution.
                </p>
              </div>
              <CoverStudio
                title={link.title}
                domain={link.domain}
                initialColor={link.coverColor}
                onApplyCover={(dataUrl, color) => {
                  onApplyCustomCover(link.id, dataUrl, color);
                  onShareFeedback('Cover updated');
                }}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
