import { useEffect, useRef, useState } from 'react';
import { Check, Download } from 'lucide-react';

type CoverPattern = 'orbital' | 'prism' | 'grid' | 'horizon';
type CoverResolution = '1K' | '2K' | '4K';

const RESOLUTION_MAP: Record<CoverResolution, { width: number; height: number; label: string }> = {
  '1K': { width: 1024, height: 576, label: '1K (1024×576)' },
  '2K': { width: 2048, height: 1152, label: '2K (2048×1152)' },
  '4K': { width: 3840, height: 2160, label: '4K (3840×2160)' },
};

const PALETTES = [
  { name: 'Neon Sky', primary: '#38BDF8', secondary: '#0F172A' },
  { name: 'Cobalt', primary: '#3B82F6', secondary: '#0B1026' },
  { name: 'Indigo', primary: '#6366F1', secondary: '#0E0D24' },
  { name: 'Cyan Teal', primary: '#22D3EE', secondary: '#061B24' },
  { name: 'Emerald', primary: '#10B981', secondary: '#061C16' },
  { name: 'Violet', primary: '#8B5CF6', secondary: '#140C29' },
];

interface CoverStudioProps {
  title: string;
  domain: string;
  initialColor: string;
  onApplyCover: (dataUrl: string, color: string) => void;
}

function drawCoverCanvas(
  canvas: HTMLCanvasElement,
  options: {
    width: number;
    height: number;
    primary: string;
    secondary: string;
    pattern: CoverPattern;
    title: string;
    domain: string;
  },
) {
  canvas.width = options.width;
  canvas.height = options.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const { width: w, height: h, primary, secondary, pattern } = options;

  // Background gradient
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, secondary);
  bg.addColorStop(1, '#04070F');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Ambient glow
  const glow = ctx.createRadialGradient(w * 0.78, h * 0.25, w * 0.04, w * 0.78, h * 0.25, w * 0.65);
  glow.addColorStop(0, primary + 'CC');
  glow.addColorStop(0.5, primary + '2E');
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  ctx.save();
  if (pattern === 'orbital') {
    for (let i = 1; i <= 5; i++) {
      ctx.beginPath();
      ctx.arc(w * 0.78, h * 0.3, w * (0.09 * i), 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255,255,255,${0.26 - i * 0.04})`;
      ctx.lineWidth = Math.max(1.5, w * 0.002);
      ctx.stroke();
    }
  } else if (pattern === 'prism') {
    for (let i = 0; i < 6; i++) {
      ctx.beginPath();
      ctx.moveTo(w * (0.35 + i * 0.1), 0);
      ctx.lineTo(w * (0.65 + i * 0.08), h);
      ctx.lineTo(w * (0.76 + i * 0.08), h);
      ctx.lineTo(w * (0.43 + i * 0.1), 0);
      ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? `${primary}24` : 'rgba(255,255,255,0.06)';
      ctx.fill();
    }
  } else if (pattern === 'grid') {
    const step = Math.round(w / 18);
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = Math.max(1, w * 0.0012);
    for (let x = 0; x <= w; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y <= h; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
  } else {
    // Horizon arc
    const arcGrad = ctx.createRadialGradient(w * 0.5, h * 1.45, w * 0.65, w * 0.5, h * 1.45, w * 0.9);
    arcGrad.addColorStop(0, 'rgba(0,0,0,0)');
    arcGrad.addColorStop(0.72, `${primary}EE`);
    arcGrad.addColorStop(0.84, `${primary}33`);
    arcGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = arcGrad;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.restore();

  // Subtle bottom readability scrim
  const scrim = ctx.createLinearGradient(0, h * 0.45, 0, h);
  scrim.addColorStop(0, 'rgba(4,7,15,0)');
  scrim.addColorStop(1, 'rgba(4,7,15,0.82)');
  ctx.fillStyle = scrim;
  ctx.fillRect(0, 0, w, h);

  // Subtle domain watermark label for exported artwork
  ctx.fillStyle = 'rgba(255,255,255,0.68)';
  ctx.font = `500 ${Math.round(w * 0.022)}px "JetBrains Mono", monospace`;
  ctx.fillText(options.domain.toUpperCase(), w * 0.06, h * 0.84);
}

export function CoverStudio({ title, domain, initialColor, onApplyCover }: CoverStudioProps) {
  const previewRef = useRef<HTMLCanvasElement | null>(null);
  const [primary, setPrimary] = useState(initialColor || '#38BDF8');
  const [secondary, setSecondary] = useState('#0B1026');
  const [pattern, setPattern] = useState<CoverPattern>('orbital');
  const [resolution, setResolution] = useState<CoverResolution>('1K');
  const [applied, setApplied] = useState(false);

  useEffect(() => {
    if (!previewRef.current) return;
    drawCoverCanvas(previewRef.current, {
      width: 960,
      height: 540,
      primary,
      secondary,
      pattern,
      title,
      domain,
    });
    setApplied(false);
  }, [primary, secondary, pattern, title, domain]);

  function handleApply() {
    if (!previewRef.current) return;
    const dataUrl = previewRef.current.toDataURL('image/jpeg', 0.88);
    onApplyCover(dataUrl, primary);
    setApplied(true);
  }

  function handleDownload() {
    const spec = RESOLUTION_MAP[resolution];
    const offscreen = document.createElement('canvas');
    drawCoverCanvas(offscreen, {
      width: spec.width,
      height: spec.height,
      primary,
      secondary,
      pattern,
      title,
      domain,
    });
    const link = document.createElement('a');
    link.download = `${domain.replace(/[^a-z0-9]/gi, '_')}_${resolution}.png`;
    link.href = offscreen.toDataURL('image/png');
    link.click();
  }

  return (
    <div className="space-y-5">
      <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-950">
        <canvas ref={previewRef} className="w-full aspect-video block" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-600 dark:text-slate-400">Accent palette</p>
          <div className="flex flex-wrap gap-2">
            {PALETTES.map((p) => (
              <button
                key={p.name}
                type="button"
                onClick={() => {
                  setPrimary(p.primary);
                  setSecondary(p.secondary);
                }}
                aria-label={p.name}
                className={`w-9 h-9 rounded-xl transition-transform cursor-pointer ${
                  primary.toLowerCase() === p.primary.toLowerCase()
                    ? 'scale-105 ring-2 ring-sky-400 ring-offset-2 ring-offset-white dark:ring-offset-slate-950'
                    : 'hover:scale-105'
                }`}
                style={{ background: `linear-gradient(135deg, ${p.primary}, ${p.secondary})` }}
              />
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-slate-600 dark:text-slate-400">Geometry style</p>
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800/80">
            {(['orbital', 'prism', 'grid', 'horizon'] as CoverPattern[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPattern(p)}
                className={`flex-1 py-1.5 text-xs font-medium capitalize rounded-lg transition-colors cursor-pointer ${
                  pattern === p
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-sky-300 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {p}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200/80 dark:border-slate-800/80">
        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-600 dark:text-slate-400">Export size</span>
          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800/80">
            {(['1K', '2K', '4K'] as CoverResolution[]).map((size) => (
              <button
                key={size}
                type="button"
                onClick={() => setResolution(size)}
                className={`px-3 py-1 text-xs font-mono font-medium rounded-lg transition-colors cursor-pointer ${
                  resolution === size
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {size}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleApply}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            {applied && <Check className="w-4 h-4" />}
            {applied ? 'Applied' : 'Apply cover'}
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-200/60 dark:hover:bg-slate-800/60 text-slate-900 dark:text-slate-100 text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            Download {resolution}
          </button>
        </div>
      </div>
    </div>
  );
}
