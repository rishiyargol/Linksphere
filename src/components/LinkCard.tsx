import { Bookmark } from 'lucide-react';
import type { LinkItem } from '../types/linksphere';
import { CoverVisual } from './CoverVisual';

interface LinkCardProps {
  link: LinkItem;
  customCoverUrl?: string;
  onSelect: (link: LinkItem) => void;
  onToggleSave: (link: LinkItem) => void;
  layout?: 'carousel' | 'grid';
}

export function LinkCard({
  link,
  customCoverUrl,
  onSelect,
  onToggleSave,
  layout = 'carousel',
}: LinkCardProps) {
  const widthClass =
    layout === 'carousel'
      ? 'w-[280px] sm:w-[320px] lg:w-[350px] shrink-0 snap-start'
      : 'w-full';

  return (
    <article
      className={`group relative rounded-3xl overflow-hidden glass-panel transition-transform duration-200 ease-out hover:-translate-y-0.5 focus-within:ring-2 focus-within:ring-sky-400/60 ${widthClass}`}
    >
      <button
        type="button"
        onClick={() => onSelect(link)}
        className="w-full text-left block cursor-pointer focus:outline-none"
      >
        <div className="relative h-44 sm:h-48 w-full overflow-hidden">
          <CoverVisual
            color={link.coverColor}
            imageKey={link.coverImageKey}
            customDataUrl={customCoverUrl}
            url={link.url}
            title={link.title}
            domain={link.domain}
            className="w-full h-full"
          />
          <div className="absolute bottom-3.5 left-4 right-14">
            <p className="font-mono text-[11px] text-white/80 truncate">{link.domain}</p>
            <h3 className="font-display text-lg sm:text-xl font-semibold text-white leading-snug tracking-tight line-clamp-2 mt-0.5">
              {link.title}
            </h3>
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-2.5">
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-2 min-h-[42px]">
            {link.description || `Saved resource from ${link.domain}.`}
          </p>
          <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <div className="flex items-center gap-1.5 truncate">
              {link.topicTags.slice(0, 3).map((tag, idx) => (
                <span key={`${tag}-${idx}`} className="flex items-center gap-1.5">
                  {idx > 0 && <span aria-hidden="true">·</span>}
                  <span>{tag}</span>
                </span>
              ))}
            </div>
            {link.isCatalogLink && (
              <span className="inline-flex items-center gap-1 font-mono tabular-nums text-amber-500 shrink-0">
                ★ {link.ratingCount ? ((link.ratingSum || 0) / link.ratingCount).toFixed(1) : 'New'}
              </span>
            )}
          </div>
        </div>
      </button>

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onToggleSave(link);
        }}
        aria-label={link.isSaved ? `Remove ${link.title} from saved` : `Save ${link.title}`}
        className={`absolute top-3 right-3 min-h-[38px] min-w-[38px] rounded-xl backdrop-blur-md flex items-center justify-center transition-colors cursor-pointer ${
          link.isSaved
            ? 'bg-sky-400 text-slate-950'
            : 'bg-slate-950/50 text-white hover:bg-slate-950/75'
        }`}
      >
        <Bookmark className={`w-4 h-4 ${link.isSaved ? 'fill-current' : ''}`} />
      </button>
    </article>
  );
}
