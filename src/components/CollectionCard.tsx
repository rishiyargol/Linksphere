import type { CollectionItem } from '../types/linksphere';
import { CoverVisual } from './CoverVisual';

interface CollectionCardProps {
  collection: CollectionItem;
  linkCount: number;
  onSelect: (collection: CollectionItem) => void;
  layout?: 'carousel' | 'grid';
}

export function CollectionCard({
  collection,
  linkCount,
  onSelect,
  layout = 'carousel',
}: CollectionCardProps) {
  const widthClass =
    layout === 'carousel'
      ? 'w-[290px] sm:w-[340px] lg:w-[380px] shrink-0 snap-start'
      : 'w-full';

  return (
    <button
      type="button"
      onClick={() => onSelect(collection)}
      className={`group text-left rounded-3xl overflow-hidden glass-panel transition-transform duration-200 ease-out hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60 cursor-pointer block ${widthClass}`}
    >
      <div className="relative h-48 sm:h-52 w-full overflow-hidden">
        <CoverVisual
          color={collection.accentColor}
          imageKey={collection.coverImageKey}
          title={collection.name}
          className="w-full h-full"
        />
        <div className="absolute inset-x-5 bottom-4">
          <p className="text-xs font-mono tabular-nums text-white/80 mb-1">
            {linkCount.toLocaleString()} {linkCount === 1 ? 'link' : 'links'}
            {collection.isSuggested ? ' · Suggested' : ''}
          </p>
          <h3 className="font-display text-xl sm:text-2xl font-semibold text-white tracking-tight leading-tight">
            {collection.name}
          </h3>
        </div>
      </div>
      <div className="px-5 py-4">
        <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-2 min-h-[42px]">
          {collection.description}
        </p>
      </div>
    </button>
  );
}
