import { useState } from 'react';
import { getCoverImageUrl, hexToRgba } from '../lib/colors';

interface CoverVisualProps {
  color: string;
  imageKey?: string;
  customDataUrl?: string;
  title: string;
  domain?: string;
  className?: string;
  compact?: boolean;
}

export function CoverVisual({
  color,
  imageKey,
  customDataUrl,
  title,
  domain,
  className = '',
  compact = false,
}: CoverVisualProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const resolvedSrc = customDataUrl || (!imgFailed ? getCoverImageUrl(imageKey) : undefined);

  const initials = (domain || title || 'LS')
    .replace(/^www\./i, '')
    .split(/[.\s-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

  return (
    <div
      className={`relative overflow-hidden ${className}`}
      style={{
        background: `linear-gradient(135deg, ${hexToRgba(color, 0.92)} 0%, #0B1221 100%)`,
      }}
    >
      {resolvedSrc ? (
        <>
          <img
            src={resolvedSrc}
            alt={`${title} cover`}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-105"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#060912]/90 via-[#060912]/35 to-transparent" />
          <div
            className="absolute inset-0 opacity-35 mix-blend-screen"
            style={{
              background: `radial-gradient(circle at 85% 15%, ${color}, transparent 58%)`,
            }}
          />
        </>
      ) : (
        <>
          <div className="absolute inset-0 ambient-mesh" />
          <svg
            aria-hidden="true"
            viewBox="0 0 400 240"
            preserveAspectRatio="xMidYMid slice"
            className="absolute inset-0 w-full h-full opacity-25"
          >
            <circle cx="320" cy="40" r="110" fill="none" stroke="white" strokeWidth="1" />
            <circle cx="320" cy="40" r="70" fill="none" stroke="white" strokeWidth="0.75" />
            <path d="M0 190 Q120 120 260 170 T400 130" fill="none" stroke="white" strokeWidth="1" />
          </svg>
          <div className="absolute inset-0 bg-gradient-to-t from-[#060912]/80 via-[#060912]/15 to-transparent" />
          {!compact && (
            <div className="absolute top-4 right-5 font-display font-bold text-3xl tracking-tight text-white/30 select-none">
              {initials}
            </div>
          )}
        </>
      )}
    </div>
  );
}
