export type MusicUrlKind = 'audio' | 'youtube' | 'soundcloud' | 'link';

export interface ParsedMusicUrl {
  kind: MusicUrlKind;
  openUrl: string;
  embedUrl?: string;
  host: string;
  label: string;
}

const DIRECT_AUDIO_EXT_RE = /\.(mp3|wav|ogg|m4a|aac|flac|webm|opus)$/i;
const YOUTUBE_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const PLAYLIST_ID_RE = /^[a-zA-Z0-9_-]{10,64}$/;

function extractYouTubeEmbed(parsed: URL): string | null {
  const host = parsed.hostname.toLowerCase();
  const isYoutube =
    host === 'youtube.com' ||
    host === 'www.youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com';
  const isShort = host === 'youtu.be' || host === 'www.youtu.be';

  if (!isYoutube && !isShort) return null;

  if (isShort) {
    const id = parsed.pathname.split('/').filter(Boolean)[0] || '';
    if (YOUTUBE_ID_RE.test(id)) {
      return `https://www.youtube-nocookie.com/embed/${id}`;
    }
    return null;
  }

  const v = parsed.searchParams.get('v') || '';
  if (YOUTUBE_ID_RE.test(v)) {
    return `https://www.youtube-nocookie.com/embed/${v}`;
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (
    segments.length >= 2 &&
    (segments[0] === 'embed' || segments[0] === 'shorts' || segments[0] === 'live') &&
    YOUTUBE_ID_RE.test(segments[1]!)
  ) {
    return `https://www.youtube-nocookie.com/embed/${segments[1]!}`;
  }

  const list = parsed.searchParams.get('list') || '';
  if (PLAYLIST_ID_RE.test(list)) {
    return `https://www.youtube-nocookie.com/embed/videoseries?list=${encodeURIComponent(list)}`;
  }

  return null;
}

export function deriveTitleFromMusicUrl(input: string): string {
  try {
    const parsed = new URL(input.trim());
    const lastSegment = parsed.pathname.split('/').filter(Boolean).pop() || '';
    if (lastSegment && DIRECT_AUDIO_EXT_RE.test(lastSegment)) {
      const cleaned = decodeURIComponent(lastSegment)
        .replace(DIRECT_AUDIO_EXT_RE, '')
        .replace(/[-_]+/g, ' ')
        .trim();
      if (cleaned) return cleaned.slice(0, 80);
    }
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return 'Musik';
  }
}

export function parseMusicUrl(input: string): ParsedMusicUrl | null {
  const raw = input.trim();
  if (!raw) return null;

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');

  if (DIRECT_AUDIO_EXT_RE.test(parsed.pathname)) {
    return {
      kind: 'audio',
      openUrl: parsed.href,
      host,
      label: 'Audio',
    };
  }

  const youtubeEmbed = extractYouTubeEmbed(parsed);
  if (youtubeEmbed) {
    return {
      kind: 'youtube',
      openUrl: parsed.href,
      embedUrl: youtubeEmbed,
      host,
      label: host === 'music.youtube.com' ? 'YouTube Music' : 'YouTube',
    };
  }

  if (host === 'soundcloud.com' || host === 'm.soundcloud.com') {
    return {
      kind: 'soundcloud',
      openUrl: parsed.href,
      embedUrl: `https://w.soundcloud.com/player/?url=${encodeURIComponent(parsed.href)}&color=%23007aff&auto_play=false&hide_related=true&show_comments=false&show_user=true&show_reposts=false&show_teaser=false&visual=false`,
      host,
      label: 'SoundCloud',
    };
  }

  return {
    kind: 'link',
    openUrl: parsed.href,
    host,
    label: host || 'Tautan',
  };
}

export type StatusFontStyle = 'sans' | 'bold' | 'serif' | 'mono';
export type StatusAudience = 'all' | 'contacts' | 'selected' | 'only_me';

export interface StatusMediaMeta {
  width?: number;
  height?: number;
  fps?: number;
  durationSec?: number;
  fileSizeBytes?: number;
  resolutionLabel?: string;
  qualityPreset?: 'original' | 'uhd4k' | 'fhd1080';
  filter?: string;
}

export interface StatusMetaPayload {
  text: string;
  font?: StatusFontStyle;
  stickers?: string[];
  musicUrl?: string;
  musicTitle?: string;
  audience?: StatusAudience;
  media?: StatusMediaMeta;
}

const STATUS_META_PREFIX = '[[OBROL_META]]';

export function encodeStatusBody(meta: StatusMetaPayload): string {
  const hasExtras =
    (meta.font && meta.font !== 'sans') ||
    (meta.stickers && meta.stickers.length > 0) ||
    Boolean(meta.musicUrl) ||
    Boolean(meta.media);
  if (!hasExtras) return meta.text.trim();
  const payload: Record<string, unknown> = {
    t: meta.text.trim(),
    f: meta.font || 'sans',
    s: (meta.stickers || []).slice(0, 8),
    m: meta.musicUrl || '',
    mt: meta.musicTitle || '',
  };
  if (meta.media) {
    payload['md'] = {
      w: meta.media.width,
      h: meta.media.height,
      fps: meta.media.fps,
      dur: meta.media.durationSec,
      sz: meta.media.fileSizeBytes,
      res: meta.media.resolutionLabel,
      q: meta.media.qualityPreset,
      flt: meta.media.filter,
    };
  }
  return `${STATUS_META_PREFIX}${JSON.stringify(payload)}`;
}

export function decodeStatusBody(rawBody: string): StatusMetaPayload {
  if (!rawBody || !rawBody.startsWith(STATUS_META_PREFIX)) {
    return { text: rawBody || '' };
  }
  try {
    const parsed = JSON.parse(rawBody.slice(STATUS_META_PREFIX.length)) as {
      t?: string;
      f?: string;
      s?: string[];
      m?: string;
      mt?: string;
      md?: {
        w?: number;
        h?: number;
        fps?: number;
        dur?: number;
        sz?: number;
        res?: string;
        q?: string;
        flt?: string;
      };
    };
    const font: StatusFontStyle =
      parsed.f === 'bold' || parsed.f === 'serif' || parsed.f === 'mono' ? parsed.f : 'sans';
    const media: StatusMediaMeta | undefined =
      parsed.md && typeof parsed.md === 'object'
        ? {
            width: typeof parsed.md.w === 'number' ? parsed.md.w : undefined,
            height: typeof parsed.md.h === 'number' ? parsed.md.h : undefined,
            fps: typeof parsed.md.fps === 'number' ? parsed.md.fps : undefined,
            durationSec: typeof parsed.md.dur === 'number' ? parsed.md.dur : undefined,
            fileSizeBytes: typeof parsed.md.sz === 'number' ? parsed.md.sz : undefined,
            resolutionLabel: typeof parsed.md.res === 'string' ? parsed.md.res : undefined,
            qualityPreset:
              parsed.md.q === 'original' || parsed.md.q === 'uhd4k' || parsed.md.q === 'fhd1080'
                ? parsed.md.q
                : undefined,
            filter: typeof parsed.md.flt === 'string' ? parsed.md.flt : undefined,
          }
        : undefined;
    return {
      text: typeof parsed.t === 'string' ? parsed.t : '',
      font,
      stickers: Array.isArray(parsed.s) ? parsed.s.filter((x) => typeof x === 'string').slice(0, 8) : [],
      musicUrl: typeof parsed.m === 'string' && parsed.m ? parsed.m : undefined,
      musicTitle: typeof parsed.mt === 'string' && parsed.mt ? parsed.mt : undefined,
      media,
    };
  } catch {
    return { text: rawBody };
  }
}

export function getStatusFontClass(font?: StatusFontStyle): string {
  if (font === 'bold') return 'font-extrabold tracking-tight';
  if (font === 'serif') return 'font-serif italic';
  if (font === 'mono') return 'font-mono tracking-tight';
  return 'font-medium';
}
