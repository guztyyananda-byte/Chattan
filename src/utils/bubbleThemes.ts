export type BubbleGradientPresetKey =
  | 'solid'
  | 'ocean'
  | 'sunset'
  | 'aurora'
  | 'emerald'
  | 'berry'
  | 'amber'
  | 'midnight'
  | 'custom';

export type GradientAngle = 90 | 135 | 180 | 225;

export interface BubbleGradientConfig {
  preset: BubbleGradientPresetKey;
  fromHex: string;
  toHex: string;
  angle: GradientAngle;
}

export interface BubbleGradientPreset {
  key: Exclude<BubbleGradientPresetKey, 'custom'>;
  label: string;
  colors: string[];
  angle: GradientAngle;
}

export const GRADIENT_ANGLES: GradientAngle[] = [90, 135, 180, 225];

export const BUBBLE_GRADIENT_PRESETS: BubbleGradientPreset[] = [
  {
    key: 'solid',
    label: 'Aksen Standar',
    colors: [],
    angle: 135,
  },
  {
    key: 'ocean',
    label: 'Ocean Mist',
    colors: ['#007AFF', '#06B6D4'],
    angle: 135,
  },
  {
    key: 'sunset',
    label: 'Coral Sunset',
    colors: ['#F97316', '#EC4899'],
    angle: 135,
  },
  {
    key: 'aurora',
    label: 'Aurora Dusk',
    colors: ['#4F46E5', '#9333EA', '#DB2777'],
    angle: 135,
  },
  {
    key: 'emerald',
    label: 'Forest Mint',
    colors: ['#047857', '#0D9488'],
    angle: 135,
  },
  {
    key: 'berry',
    label: 'Berry Velvet',
    colors: ['#BE185D', '#6D28D9'],
    angle: 135,
  },
  {
    key: 'amber',
    label: 'Golden Hour',
    colors: ['#D97706', '#E11D48'],
    angle: 135,
  },
  {
    key: 'midnight',
    label: 'Midnight Slate',
    colors: ['#1E293B', '#334155'],
    angle: 135,
  },
];

export const DEFAULT_BUBBLE_GRADIENT: BubbleGradientConfig = {
  preset: 'solid',
  fromHex: '#007AFF',
  toHex: '#06B6D4',
  angle: 135,
};

export function isValidHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.trim());
}

export function normalizeBubbleGradient(raw: unknown): BubbleGradientConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_BUBBLE_GRADIENT };
  const obj = raw as Partial<BubbleGradientConfig>;
  const validPreset: BubbleGradientPresetKey =
    obj.preset === 'custom' || BUBBLE_GRADIENT_PRESETS.some((p) => p.key === obj.preset)
      ? (obj.preset as BubbleGradientPresetKey)
      : DEFAULT_BUBBLE_GRADIENT.preset;
  const fromHex = isValidHexColor(obj.fromHex)
    ? obj.fromHex.trim().toUpperCase()
    : DEFAULT_BUBBLE_GRADIENT.fromHex;
  const toHex = isValidHexColor(obj.toHex)
    ? obj.toHex.trim().toUpperCase()
    : DEFAULT_BUBBLE_GRADIENT.toHex;
  const angle = GRADIENT_ANGLES.includes(obj.angle as GradientAngle)
    ? (obj.angle as GradientAngle)
    : DEFAULT_BUBBLE_GRADIENT.angle;

  return { preset: validPreset, fromHex, toHex, angle };
}

export function getBubbleGradientColors(config: BubbleGradientConfig): string[] {
  if (config.preset === 'custom') {
    return [config.fromHex, config.toHex];
  }
  const found = BUBBLE_GRADIENT_PRESETS.find((p) => p.key === config.preset);
  return found ? found.colors : [];
}

export function buildBubbleGradientCss(config: BubbleGradientConfig): string | null {
  if (config.preset === 'solid') return null;
  const colors = getBubbleGradientColors(config);
  if (colors.length < 2) return null;
  return `linear-gradient(${config.angle}deg, ${colors.join(', ')})`;
}

export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = isValidHexColor(hex) ? hex.trim().slice(1) : '007AFF';
  return {
    r: parseInt(clean.slice(0, 2), 16),
    g: parseInt(clean.slice(2, 4), 16),
    b: parseInt(clean.slice(4, 6), 16),
  };
}

export function getRelativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex);
  const toLinear = (channel: number) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function getContrastRatio(lumA: number, lumB: number): number {
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2));
}

export function getAverageGradientLuminance(config: BubbleGradientConfig): number {
  const colors = getBubbleGradientColors(config);
  if (colors.length === 0) return getRelativeLuminance('#007AFF');
  const sum = colors.reduce((acc, c) => acc + getRelativeLuminance(c), 0);
  return sum / colors.length;
}

/**
 * Picks white or dark slate text automatically so sent messages stay legible on any custom gradient.
 */
export function getReadableTextColor(config: BubbleGradientConfig): '#FFFFFF' | '#0F172A' {
  if (config.preset === 'solid') return '#FFFFFF';
  const avgLum = getAverageGradientLuminance(config);
  const contrastWhite = getContrastRatio(1, avgLum);
  const contrastDark = getContrastRatio(avgLum, getRelativeLuminance('#0F172A'));
  return contrastDark > contrastWhite ? '#0F172A' : '#FFFFFF';
}

export function getBubbleContrastRatio(config: BubbleGradientConfig): number {
  const textHex = getReadableTextColor(config);
  const avgLum = getAverageGradientLuminance(config);
  return getContrastRatio(getRelativeLuminance(textHex), avgLum);
}

export function applyBubbleGradientToDom(config: BubbleGradientConfig): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const gradientCss = buildBubbleGradientCss(config);
  if (!gradientCss) {
    root.style.removeProperty('--ios-bubble-sent-bg');
    root.style.setProperty('--ios-bubble-sent-text', '#FFFFFF');
    root.dataset.bubbleGradient = 'off';
    return;
  }
  root.style.setProperty('--ios-bubble-sent-bg', gradientCss);
  root.style.setProperty('--ios-bubble-sent-text', getReadableTextColor(config));
  root.dataset.bubbleGradient = 'on';
}
