import { useEffect, useRef, useState } from 'react';
import { getCoverImageUrl, hexToRgba, isSafeHttpUrl } from '../lib/colors';

interface CoverVisualProps {
  color: string;
  imageKey?: string;
  customDataUrl?: string;
  url?: string;
  showScreenshot?: boolean;
  screenshotNonce?: number;
  title: string;
  domain?: string;
  className?: string;
  compact?: boolean;
  eager?: boolean;
}

function hashSeed(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i++) {
    h = (h * 31 + input.charCodeAt(i)) >>> 0;
  }
  return h;
}

export function CoverVisual({
  color,
  imageKey,
  customDataUrl,
  url,
  showScreenshot = true,
  screenshotNonce = 0,
  title,
  domain,
  className = '',
  compact = false,
  eager = false,
}: CoverVisualProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState(eager);
  const [imgFailed, setImgFailed] = useState(false);

  const safePageUrl = showScreenshot && !customDataUrl && url && isSafeHttpUrl(url) ? url : '';
  const screenshotSrc = safePageUrl
    ? `/api/screenshot?url=${encodeURIComponent(safePageUrl)}${screenshotNonce ? `&refresh=1&v=${screenshotNonce}` : ''}`
    : '';

  const [loadedSrc, setLoadedSrc] = useState('');
  const [failedSrc, setFailedSrc] = useState('');

  useEffect(() => {
    if (eager || !screenshotSrc || inView) return;
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '260px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [eager, screenshotSrc, inView]);

  const fallbackSrc = customDataUrl || (!imgFailed ? getCoverImageUrl(imageKey) : undefined);
  const shouldLoadScreenshot = Boolean(screenshotSrc && inView && failedSrc !== screenshotSrc);
  const isScreenshotVisible = Boolean(screenshotSrc && loadedSrc === screenshotSrc);

  const key = (domain || title || 'LS').toLowerCase();
  const seed = hashSeed(key);
  const motif = seed % 3;

  const initials = (domain || title || 'LS')
    .replace(/^www\./i, '')
    .split(/[.\s-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

  return (
    <div
      ref={containerRef}
      className={`relative overflow-hidden ${className}`}
      style={{
        background: `linear-gradient(${115 + (seed % 50)}deg, ${hexToRgba(color, 0.96)} 0%, ${hexToRgba(color, 0.38)} 48%, #070B14 100%)`,
      }}
    >
      {/* Base artwork: custom cover, curated backdrop, or geometric motif while screenshot loads */}
      {fallbackSrc ? (
        <>
          <img
            src={fallbackSrc}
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
          <div
            className="absolute inset-0"
            style={{
              background: `radial-gradient(circle at ${20 + (seed % 65)}% ${18 + (seed % 32)}%, rgba(255,255,255,0.22), transparent 55%)`,
            }}
          />
          <svg
            aria-hidden="true"
            viewBox="0 0 400 240"
            preserveAspectRatio="xMidYMid slice"
            className="absolute inset-0 w-full h-full opacity-30 transition-transform duration-500 ease-out group-hover:scale-105"
          >
            {motif === 0 && (
              <>
                <circle cx={290 - (seed % 60)} cy={60 + (seed % 40)} r="120" fill="none" stroke="white" strokeWidth="1" />
                <circle cx={290 - (seed % 60)} cy={60 + (seed % 40)} r="80" fill="none" stroke="white" strokeWidth="0.8" />
                <circle cx={290 - (seed % 60)} cy={60 + (seed % 40)} r="40" fill="none" stroke="white" strokeWidth="0.7" />
              </>
            )}
            {motif === 1 && (
              <>
                <path d="M120 0 L240 240 L290 240 L170 0 Z" fill="white" fillOpacity="0.12" />
                <path d="M220 0 L340 240 L375 240 L255 0 Z" fill="white" fillOpacity="0.08" />
                <line x1="0" y1="150" x2="400" y2="90" stroke="white" strokeWidth="0.8" />
              </>
            )}
            {motif === 2 && (
              <>
                <path d="M0 175 Q110 105 230 155 T400 105" fill="none" stroke="white" strokeWidth="1" />
                <path d="M0 200 Q130 135 260 180 T400 135" fill="none" stroke="white" strokeWidth="0.8" />
                <circle cx={100 + (seed % 180)} cy="65" r="24" fill="white" fillOpacity="0.14" />
              </>
            )}
          </svg>
          <div className="absolute inset-0 bg-gradient-to-t from-[#060912]/88 via-[#060912]/22 to-transparent" />
          {!compact && !isScreenshotVisible && (
            <div className="absolute top-4 left-5 font-display font-bold text-4xl tracking-tight text-white/25 select-none">
              {initials}
            </div>
          )}
        </>
      )}

      {/* Live webpage screenshot overlay */}
      {shouldLoadScreenshot && (
        <img
          src={screenshotSrc}
          alt={`Live preview of ${domain || title}`}
          decoding="async"
          onLoad={() => setLoadedSrc(screenshotSrc)}
          onError={() => setFailedSrc(screenshotSrc)}
          className={`absolute inset-0 w-full h-full object-cover object-top transition-all duration-500 ease-out group-hover:scale-[1.03] ${
            isScreenshotVisible ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}

      {/* Subtle legibility scrim above screenshot */}
      {isScreenshotVisible && (
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#060912]/90 via-[#060912]/28 to-[#060912]/10" />
      )}
    </div>
  );
}
