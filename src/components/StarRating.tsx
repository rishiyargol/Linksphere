import { useState } from 'react';
import { Star } from 'lucide-react';

interface StarRatingProps {
  value: number;
  count?: number;
  interactive?: boolean;
  size?: 'sm' | 'md' | 'lg';
  showSummary?: boolean;
  onRate?: (score: number) => void;
  disabled?: boolean;
}

const SIZE_CLASS: Record<NonNullable<StarRatingProps['size']>, string> = {
  sm: 'w-3.5 h-3.5',
  md: 'w-4 h-4',
  lg: 'w-5 h-5',
};

export function StarRating({
  value,
  count,
  interactive = false,
  size = 'md',
  showSummary = true,
  onRate,
  disabled = false,
}: StarRatingProps) {
  const [hovered, setHovered] = useState<number | null>(null);
  const displayValue = hovered ?? value;
  const iconSize = SIZE_CLASS[size];

  return (
    <div className="inline-flex items-center gap-1.5">
      <div
        className="inline-flex items-center gap-0.5"
        role={interactive ? 'radiogroup' : 'img'}
        aria-label={
          interactive
            ? `Rate from 1 to 5 stars. Currently ${value ? `${value} out of 5` : 'unrated'}`
            : count
              ? `Average rating ${value.toFixed(1)} out of 5 from ${count} ratings`
              : 'No ratings yet'
        }
        onMouseLeave={() => setHovered(null)}
      >
        {[1, 2, 3, 4, 5].map((star) => {
          const filled = displayValue >= star - 0.25;
          if (!interactive) {
            return (
              <Star
                key={star}
                className={`${iconSize} ${
                  filled
                    ? 'text-amber-400 fill-amber-400'
                    : 'text-slate-400/50 dark:text-slate-600'
                }`}
              />
            );
          }
          return (
            <button
              key={star}
              type="button"
              disabled={disabled}
              onMouseEnter={() => setHovered(star)}
              onClick={(e) => {
                e.stopPropagation();
                onRate?.(star);
              }}
              aria-label={`Rate ${star} ${star === 1 ? 'star' : 'stars'}`}
              aria-checked={Math.round(value) === star}
              role="radio"
              className="p-0.5 rounded-md transition-transform hover:scale-110 active:scale-95 disabled:opacity-50 cursor-pointer focus:outline-none focus:ring-2 focus:ring-sky-400/60"
            >
              <Star
                className={`${iconSize} transition-colors ${
                  filled
                    ? 'text-amber-400 fill-amber-400'
                    : 'text-slate-400/70 dark:text-slate-600 hover:text-amber-300'
                }`}
              />
            </button>
          );
        })}
      </div>

      {showSummary && (
        <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
          {count && count > 0 ? (
            <>
              {value.toFixed(1)} <span className="text-slate-400 dark:text-slate-500">({count})</span>
            </>
          ) : value > 0 ? (
            value.toFixed(1)
          ) : (
            'Unrated'
          )}
        </span>
      )}
    </div>
  );
}
