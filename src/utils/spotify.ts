export type SpotifyEntityType = 'track' | 'album' | 'playlist' | 'artist' | 'episode' | 'show';

export interface ParsedSpotifyLink {
  type: SpotifyEntityType;
  id: string;
  embedUrl: string;
  openUrl: string;
}

export interface SpotifyPresetItem {
  id: string;
  title: string;
  subtitle: string;
  category: 'id' | 'chill' | 'focus' | 'pop' | 'jazz';
  url: string;
}

export const SPOTIFY_CURATED_PRESETS: SpotifyPresetItem[] = [
  {
    id: 'lofi-beats',
    title: 'Lo-Fi Beats',
    subtitle: 'Santai & Fokus',
    category: 'focus',
    url: 'https://open.spotify.com/playlist/37i9dQZF1DWWQRwui0ExPn',
  },
  {
    id: 'chill-hits',
    title: 'Chill Hits',
    subtitle: 'Lagu Santai Populer',
    category: 'chill',
    url: 'https://open.spotify.com/playlist/37i9dQZF1DX4WYpdgoIcn6',
  },
  {
    id: 'today-top-hits',
    title: "Today's Top Hits",
    subtitle: 'Hits Global Teratas',
    category: 'pop',
    url: 'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M',
  },
  {
    id: 'kopi-pagi',
    title: 'Puncak Klasik / Jazz',
    subtitle: 'Jazz Vibes',
    category: 'jazz',
    url: 'https://open.spotify.com/playlist/37i9dQZF1DX0SM0LYsmbMT',
  },
  {
    id: 'acoustic-chill',
    title: 'Acoustic Chill',
    subtitle: 'Gitar Akustik Tenang',
    category: 'chill',
    url: 'https://open.spotify.com/playlist/37i9dQZF1DX4E3UdUs7fUx',
  },
  {
    id: 'deep-focus',
    title: 'Deep Focus',
    subtitle: 'Instrumental Kerja',
    category: 'focus',
    url: 'https://open.spotify.com/playlist/37i9dQZF1DWZeKCadgRdKQ',
  },
];

const VALID_TYPES = new Set<SpotifyEntityType>([
  'track',
  'album',
  'playlist',
  'artist',
  'episode',
  'show',
]);

export function parseSpotifyUrl(input: string): ParsedSpotifyLink | null {
  const raw = input.trim();
  if (!raw) return null;

  // Support spotify:track:ID URI syntax
  const uriMatch = raw.match(/^spotify:(track|album|playlist|artist|episode|show):([a-zA-Z0-9]{10,40})$/);
  if (uriMatch) {
    const type = uriMatch[1] as SpotifyEntityType;
    const id = uriMatch[2]!;
    return {
      type,
      id,
      embedUrl: `https://open.spotify.com/embed/${type}/${id}?utm_source=generator`,
      openUrl: `https://open.spotify.com/${type}/${id}`,
    };
  }

  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase();
    if (host !== 'open.spotify.com' && host !== 'play.spotify.com' && host !== 'spotify.link') {
      return null;
    }
    // Path may include optional locale prefix like /intl-id/track/ID or /embed/track/ID
    const segments = parsed.pathname.split('/').filter(Boolean);
    let idx = 0;
    if (segments[0]?.startsWith('intl-')) idx = 1;
    if (segments[idx] === 'embed') idx += 1;

    const candidateType = segments[idx] as SpotifyEntityType | undefined;
    const candidateId = segments[idx + 1];
    if (!candidateType || !candidateId || !VALID_TYPES.has(candidateType)) return null;
    if (!/^[a-zA-Z0-9]{10,40}$/.test(candidateId)) return null;

    return {
      type: candidateType,
      id: candidateId,
      embedUrl: `https://open.spotify.com/embed/${candidateType}/${candidateId}?utm_source=generator`,
      openUrl: `https://open.spotify.com/${candidateType}/${candidateId}`,
    };
  } catch {
    return null;
  }
}

export type StatusFontStyle = 'sans' | 'bold' | 'serif' | 'mono';
export type StatusAudience = 'all' | 'contacts' | 'selected' | 'only_me';

export interface StatusMetaPayload {
  text: string;
  font?: StatusFontStyle;
  stickers?: string[];
  musicUrl?: string;
  musicTitle?: string;
  audience?: StatusAudience;
}

const STATUS_META_PREFIX = '[[OBROL_META]]';

export function encodeStatusBody(meta: StatusMetaPayload): string {
  const hasExtras =
    (meta.font && meta.font !== 'sans') ||
    (meta.stickers && meta.stickers.length > 0) ||
    Boolean(meta.musicUrl);
  if (!hasExtras) return meta.text.trim();
  return `${STATUS_META_PREFIX}${JSON.stringify({
    t: meta.text.trim(),
    f: meta.font || 'sans',
    s: (meta.stickers || []).slice(0, 8),
    m: meta.musicUrl || '',
    mt: meta.musicTitle || '',
  })}`;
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
    };
    const font: StatusFontStyle =
      parsed.f === 'bold' || parsed.f === 'serif' || parsed.f === 'mono' ? parsed.f : 'sans';
    return {
      text: typeof parsed.t === 'string' ? parsed.t : '',
      font,
      stickers: Array.isArray(parsed.s) ? parsed.s.filter((x) => typeof x === 'string').slice(0, 8) : [],
      musicUrl: typeof parsed.m === 'string' && parsed.m ? parsed.m : undefined,
      musicTitle: typeof parsed.mt === 'string' && parsed.mt ? parsed.mt : undefined,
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
