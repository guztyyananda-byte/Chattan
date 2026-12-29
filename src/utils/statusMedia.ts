export const MAX_STATUS_PHOTO_BYTES = 25 * 1024 * 1024; // 25 MB for crisp 4K photos
export const MAX_STATUS_VIDEO_BYTES = 9 * 1024 * 1024 * 1024; // 9 GB for full 4K 60fps videos
export const MAX_STATUS_AUDIO_BYTES = 5 * 1024 * 1024; // 5 MB for voice statuses

export const ALLOWED_STATUS_IMAGE_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
] as const;

export const ALLOWED_STATUS_VIDEO_MIMES = [
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-m4v',
] as const;

export const ALLOWED_STATUS_AUDIO_MIMES = [
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav',
  'audio/mp3',
] as const;

export type ResolutionTier = '4K' | '2K' | 'FHD' | 'HD' | 'SD';
export type StatusQualityPreset = 'original' | 'uhd4k' | 'fhd1080';
export type StatusMediaFilter = 'none' | 'vivid' | 'cinema' | 'warm' | 'cool' | 'bw';

export interface MediaFilterOption {
  key: StatusMediaFilter;
  labelId: string;
  labelEn: string;
  cssFilter: string;
}

export const STATUS_FILTER_OPTIONS: MediaFilterOption[] = [
  { key: 'none', labelId: 'Asli', labelEn: 'Original', cssFilter: 'none' },
  {
    key: 'vivid',
    labelId: 'Vivid',
    labelEn: 'Vivid',
    cssFilter: 'saturate(1.28) contrast(1.08)',
  },
  {
    key: 'cinema',
    labelId: 'Sinema',
    labelEn: 'Cinema',
    cssFilter: 'contrast(1.14) saturate(0.92) brightness(0.97)',
  },
  {
    key: 'warm',
    labelId: 'Hangat',
    labelEn: 'Warm',
    cssFilter: 'sepia(0.18) saturate(1.15) brightness(1.03)',
  },
  {
    key: 'cool',
    labelId: 'Sejuk',
    labelEn: 'Cool',
    cssFilter: 'hue-rotate(-8deg) saturate(1.06) contrast(1.04)',
  },
  {
    key: 'bw',
    labelId: 'Mono',
    labelEn: 'Mono',
    cssFilter: 'grayscale(1) contrast(1.12)',
  },
];

export const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'video/x-m4v': 'm4v',
  'audio/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
};

export const STATUS_FILE_PREFIX = 'file:';

const SAFE_MEDIA_FILENAME_RE = /^[a-f0-9-]{36}\.[a-z0-9]{2,5}$/;

export function normalizeMimeBase(mime: string | null | undefined): string {
  return (mime || '').split(';')[0]?.trim().toLowerCase() || '';
}

export function isAllowedStatusImageMime(mime: string | null | undefined): boolean {
  const base = normalizeMimeBase(mime);
  return (ALLOWED_STATUS_IMAGE_MIMES as readonly string[]).includes(base);
}

export function isAllowedStatusVideoMime(mime: string | null | undefined): boolean {
  const base = normalizeMimeBase(mime);
  return (ALLOWED_STATUS_VIDEO_MIMES as readonly string[]).includes(base);
}

export function isAllowedStatusAudioMime(mime: string | null | undefined): boolean {
  const base = normalizeMimeBase(mime);
  return (ALLOWED_STATUS_AUDIO_MIMES as readonly string[]).includes(base);
}

export function getStatusMaxBytes(type: 'image' | 'video' | 'voice'): number {
  if (type === 'video') return MAX_STATUS_VIDEO_BYTES;
  if (type === 'voice') return MAX_STATUS_AUDIO_BYTES;
  return MAX_STATUS_PHOTO_BYTES;
}

export function getResolutionTier(width?: number, height?: number): ResolutionTier | null {
  if (!width || !height || width <= 0 || height <= 0) return null;
  const maxDim = Math.max(width, height);
  const minDim = Math.min(width, height);
  if (maxDim >= 3840 || minDim >= 2160) return '4K';
  if (maxDim >= 2560 || minDim >= 1440) return '2K';
  if (maxDim >= 1920 || minDim >= 1080) return 'FHD';
  if (maxDim >= 1280 || minDim >= 720) return 'HD';
  return 'SD';
}

export function formatFpsLabel(fps?: number): string | null {
  if (!fps || !Number.isFinite(fps) || fps <= 0) return null;
  if (fps >= 110) return '120 FPS';
  if (fps >= 55 && fps <= 65) return '60 FPS';
  if (fps >= 45 && fps <= 54) return '50 FPS';
  if (fps >= 28 && fps <= 33) return '30 FPS';
  return `${Math.round(fps)} FPS`;
}

export function formatMediaBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatVideoDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.max(0, Math.round(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function getFilterCss(filterKey?: string): string {
  const found = STATUS_FILTER_OPTIONS.find((f) => f.key === filterKey);
  return found ? found.cssFilter : 'none';
}

export function sanitizeStoredMediaFilename(raw: string | null | undefined): string | null {
  if (!raw || !raw.startsWith(STATUS_FILE_PREFIX)) return null;
  const candidate = raw.slice(STATUS_FILE_PREFIX.length).trim();
  if (!SAFE_MEDIA_FILENAME_RE.test(candidate)) return null;
  return candidate;
}

export function parseByteRange(
  rangeHeader: string | undefined,
  totalSize: number,
): { start: number; end: number } | null {
  if (!rangeHeader || !rangeHeader.startsWith('bytes=') || totalSize <= 0) return null;
  const spec = rangeHeader.slice(6).split(',')[0]?.trim();
  if (!spec) return null;
  const [rawStart, rawEnd] = spec.split('-');
  if (rawStart === undefined || rawEnd === undefined) return null;

  if (rawStart === '' && rawEnd !== '') {
    const suffixLength = Number(rawEnd);
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) return null;
    const start = Math.max(0, totalSize - Math.floor(suffixLength));
    return { start, end: totalSize - 1 };
  }

  const start = Number(rawStart);
  const end = rawEnd === '' ? totalSize - 1 : Number(rawEnd);
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    end < start ||
    start >= totalSize
  ) {
    return null;
  }

  return {
    start: Math.floor(start),
    end: Math.min(Math.floor(end), totalSize - 1),
  };
}
