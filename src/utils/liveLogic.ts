export type LiveStreamStatus = 'scheduled' | 'live' | 'ended';
export type LiveVisibility = 'public' | 'followers' | 'private';
export type FeatureStatus = 'completed' | 'partial' | 'requires_credentials' | 'planned';

export interface LiveCapabilityItem {
  key: string;
  labelId: string;
  labelEn: string;
  status: FeatureStatus;
  detailId: string;
  detailEn: string;
}

export const LIVE_PLATFORM_COMMISSION_DEFAULT_PCT = 30;

export function getPlatformCommissionPct(): number {
  return LIVE_PLATFORM_COMMISSION_DEFAULT_PCT;
}

export function computeCreatorDiamonds(coinPrice: number, commissionPct: number): number {
  const safeCoins = Math.max(0, Math.floor(coinPrice));
  const safePct = Math.min(90, Math.max(0, commissionPct));
  return Math.max(0, Math.floor((safeCoins * (100 - safePct)) / 100));
}

export function validatePlaybackUrl(input: string | null | undefined): string | null {
  const raw = (input || '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

export function validateLiveStreamInput(input: {
  title?: unknown;
  description?: unknown;
  visibility?: unknown;
  playbackUrl?: unknown;
  slowModeSec?: unknown;
  followersOnlyChat?: unknown;
}):
  | {
      ok: true;
      data: {
        title: string;
        description: string;
        visibility: LiveVisibility;
        playbackUrl: string | null;
        slowModeSec: number;
        followersOnlyChat: boolean;
      };
    }
  | { ok: false; error: string } {
  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (title.length < 3 || title.length > 100) {
    return { ok: false, error: 'Judul live harus 3 sampai 100 karakter.' };
  }

  const description = typeof input.description === 'string' ? input.description.trim().slice(0, 500) : '';
  const visibility: LiveVisibility =
    input.visibility === 'followers' || input.visibility === 'private' ? input.visibility : 'public';

  let playbackUrl: string | null = null;
  if (typeof input.playbackUrl === 'string' && input.playbackUrl.trim().length > 0) {
    playbackUrl = validatePlaybackUrl(input.playbackUrl);
    if (!playbackUrl) {
      return { ok: false, error: 'URL playback harus menggunakan http:// atau https:// yang valid.' };
    }
  }

  const rawSlow = typeof input.slowModeSec === 'number' ? input.slowModeSec : Number(input.slowModeSec ?? 0);
  const slowModeSec = Number.isFinite(rawSlow) ? Math.min(120, Math.max(0, Math.floor(rawSlow))) : 0;

  return {
    ok: true,
    data: {
      title,
      description,
      visibility,
      playbackUrl,
      slowModeSec,
      followersOnlyChat: Boolean(input.followersOnlyChat),
    },
  };
}

const BANNED_CHAT_PATTERNS = [
  /\b(judi\s*online|slot\s*gacor|togel\s*resmi|situs\s*slot|maxwin)\b/i,
  /\b(scam\s*link|free\s*crypto\s*giveaway)\b/i,
];

export function sanitizeLiveChatBody(raw: string): { ok: true; text: string } | { ok: false; error: string } {
  const cleaned = raw.replace(/\s+/g, ' ').trim();
  if (!cleaned) {
    return { ok: false, error: 'Pesan live chat tidak boleh kosong.' };
  }
  if (cleaned.length > 260) {
    return { ok: false, error: 'Pesan maksimal 260 karakter.' };
  }
  for (const pattern of BANNED_CHAT_PATTERNS) {
    if (pattern.test(cleaned)) {
      return { ok: false, error: 'Pesan diblokir oleh filter keamanan otomatis (indikasi spam/promosi terlarang).' };
    }
  }
  return { ok: true, text: cleaned };
}

export function computeBattleSplit(hostScore: number, challengerScore: number): {
  hostPct: number;
  challengerPct: number;
} {
  const a = Math.max(0, hostScore);
  const b = Math.max(0, challengerScore);
  const total = a + b;
  if (total === 0) return { hostPct: 50, challengerPct: 50 };
  const hostPct = Math.min(95, Math.max(5, Math.round((a / total) * 100)));
  return { hostPct, challengerPct: 100 - hostPct };
}

export function determineBattleWinnerId(
  hostId: number,
  hostScore: number,
  challengerId: number | null,
  challengerScore: number,
): number | null {
  if (!challengerId) return hostScore > 0 ? hostId : null;
  if (hostScore > challengerScore) return hostId;
  if (challengerScore > hostScore) return challengerId;
  return null;
}

export function formatCompactNumber(num: number): string {
  const safe = Math.max(0, Math.floor(num));
  if (safe >= 1_000_000) return `${(safe / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (safe >= 1_000) return `${(safe / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(safe);
}

export function formatCountdownSec(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
