export const DOMAIN_PALETTE = [
  '#0284C7', // electric cobalt
  '#0EA5E9', // sky blue
  '#2563EB', // royal blue
  '#4F46E5', // indigo
  '#0891B2', // deep cyan
  '#0D9488', // slate teal
  '#7C3AED', // prism violet
  '#3B82F6', // neon blue
  '#0369A1', // oceanic
  '#1D4ED8', // sapphire
];

export const COVER_IMAGES: Record<string, string> = {
  design_systems: '/src/assets/images/cover_design_systems_1798523324809.jpg',
  ai_research: '/src/assets/images/cover_ai_research_1798523324404.jpg',
  web_engineering: '/src/assets/images/cover_web_engineering_1798523323563.jpg',
  science_space: '/src/assets/images/cover_science_space_1798523323671.jpg',
  spatial_architecture: '/src/assets/images/cover_spatial_architecture_1798523323998.jpg',
};

export function normalizeDomain(rawUrl: string): string {
  try {
    const withScheme = rawUrl.includes('://') ? rawUrl : `https://${rawUrl}`;
    return new URL(withScheme).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return rawUrl.replace(/^https?:\/\/(www\.)?/i, '').split('/')[0].toLowerCase() || 'web';
  }
}

export function getDomainCoverColor(domain: string): string {
  const clean = domain.toLowerCase().replace(/^www\./, '');
  let hash = 0;
  for (let i = 0; i < clean.length; i++) {
    hash = (hash * 31 + clean.charCodeAt(i)) >>> 0;
  }
  return DOMAIN_PALETTE[hash % DOMAIN_PALETTE.length];
}

export function isValidHexColor(color: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(color);
}

export function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function getCoverImageUrl(coverImageKey?: string): string | undefined {
  if (!coverImageKey) return undefined;
  return COVER_IMAGES[coverImageKey];
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = isValidHexColor(hex) ? hex.slice(1) : '0EA5E9';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
