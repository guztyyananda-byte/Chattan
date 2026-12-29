import { parseRtcUid } from './audioDevices';

export const AGORA_PROJECT_ID = 'MDy-uc9fu';
export const AGORA_DEFAULT_LIVE_CHANNEL = 'obrol-live';
/** Matches Agora SDK AudienceLatencyLevelType: 1 = Low Latency, 2 = Ultra-Low Latency. */
export const AGORA_LOW_LATENCY_LEVEL = 1 as const;
export const AGORA_ULTRA_LOW_LATENCY_LEVEL = 2 as const;

export type AgoraLiveRole = 'host' | 'audience';
export type AgoraAudienceLatencyLevel =
  | typeof AGORA_LOW_LATENCY_LEVEL
  | typeof AGORA_ULTRA_LOW_LATENCY_LEVEL;

export type AgoraVideoQualityPreset = '1080p_2' | '720p_2' | '480p_2';
export type AgoraAudioQualityPreset = 'high_quality_stereo' | 'music_standard' | 'speech_standard';

export const AGORA_DEFAULT_VIDEO_PRESET: AgoraVideoQualityPreset = '1080p_2';
export const AGORA_DEFAULT_AUDIO_PRESET: AgoraAudioQualityPreset = 'high_quality_stereo';

export interface AgoraQualityOption<T extends string> {
  value: T;
  labelId: string;
  labelEn: string;
  detail: string;
}

export const AGORA_VIDEO_PRESETS: ReadonlyArray<AgoraQualityOption<AgoraVideoQualityPreset>> = [
  {
    value: '1080p_2',
    labelId: 'Full HD 1080p',
    labelEn: 'Full HD 1080p',
    detail: '1920×1080 · 30 fps',
  },
  {
    value: '720p_2',
    labelId: 'HD 720p (Seimbang)',
    labelEn: 'HD 720p (Balanced)',
    detail: '1280×720 · 30 fps',
  },
  {
    value: '480p_2',
    labelId: 'SD 480p (Hemat Kuota)',
    labelEn: 'SD 480p (Data Saver)',
    detail: '640×480 · 30 fps',
  },
];

export const AGORA_AUDIO_PRESETS: ReadonlyArray<AgoraQualityOption<AgoraAudioQualityPreset>> = [
  {
    value: 'high_quality_stereo',
    labelId: 'Stereo HD (Musik & Siaran)',
    labelEn: 'HD Stereo (Broadcast & Music)',
    detail: '48 kHz · Stereo · 192 kbps',
  },
  {
    value: 'music_standard',
    labelId: 'Standar Jernih',
    labelEn: 'Clear Standard',
    detail: '48 kHz · Mono · 32 kbps',
  },
  {
    value: 'speech_standard',
    labelId: 'Suara Ringan',
    labelEn: 'Light Voice',
    detail: '32 kHz · Mono · 24 kbps',
  },
];

export interface AgoraLiveConfigInput {
  appId: string;
  channel: string;
  uidInput: string;
  token: string;
  role: AgoraLiveRole;
}

export type AgoraLiveValidationResult =
  | {
      ok: true;
      appId: string;
      channel: string;
      uid: number | null;
      token: string | null;
      role: AgoraLiveRole;
    }
  | {
      ok: false;
      field: 'appId' | 'channel' | 'uid';
      error: string;
    };

const AGORA_CHANNEL_REGEX = /^[A-Za-z0-9!#$%&()+\-:;<=.>?@[\]^_{}|~, ]+$/;

export function shouldPublishMedia(role: AgoraLiveRole): boolean {
  return role === 'host';
}

export function getAudienceRoleOptions(
  level: AgoraAudienceLatencyLevel = AGORA_LOW_LATENCY_LEVEL,
): { level: AgoraAudienceLatencyLevel } {
  return { level };
}

export function validateAgoraLiveConfig(
  input: AgoraLiveConfigInput,
  isEn = false,
): AgoraLiveValidationResult {
  const appId = input.appId.trim();
  const channel = input.channel.trim();
  const token = input.token.trim();

  if (!appId) {
    return {
      ok: false,
      field: 'appId',
      error: isEn
        ? `Agora App ID is required (open Console project ${AGORA_PROJECT_ID} -> Manage credentials).`
        : `Agora App ID wajib diisi (buka proyek Console ${AGORA_PROJECT_ID} -> Manage credentials).`,
    };
  }

  if (appId.toLowerCase() === AGORA_PROJECT_ID.toLowerCase()) {
    return {
      ok: false,
      field: 'appId',
      error: isEn
        ? `"${AGORA_PROJECT_ID}" is the Agora Console Project ID, not the 32-character App ID. Open Agora Console -> project ${AGORA_PROJECT_ID} -> Manage credentials and copy the 32-character hex App ID.`
        : `"${AGORA_PROJECT_ID}" adalah Project ID di Agora Console, bukan App ID 32 karakter. Buka Agora Console -> proyek ${AGORA_PROJECT_ID} -> Manage credentials lalu salin App ID (32 karakter hex).`,
    };
  }

  if (/\s/.test(appId) || !/^[A-Za-z0-9]{16,64}$/.test(appId)) {
    return {
      ok: false,
      field: 'appId',
      error: isEn
        ? 'App ID format looks invalid. Enter the 32-character App ID without spaces.'
        : 'Format App ID tidak valid. Masukkan App ID 32 karakter tanpa spasi.',
    };
  }

  if (!channel) {
    return {
      ok: false,
      field: 'channel',
      error: isEn
        ? 'Channel name is required and must match your Temp Token.'
        : 'Nama channel wajib diisi dan harus sama persis dengan Temp Token.',
    };
  }

  if (channel.length > 64 || !AGORA_CHANNEL_REGEX.test(channel)) {
    return {
      ok: false,
      field: 'channel',
      error: isEn
        ? 'Channel must be 1–64 valid Agora characters.'
        : 'Nama channel harus 1–64 karakter Agora yang valid.',
    };
  }

  const parsedUid = parseRtcUid(input.uidInput);
  if (Number.isNaN(parsedUid)) {
    return {
      ok: false,
      field: 'uid',
      error: isEn
        ? 'RTC UID must be empty (auto) or an integer between 1 and 4294967295.'
        : 'RTC UID harus kosong (otomatis) atau bilangan bulat antara 1 dan 4294967295.',
    };
  }

  return {
    ok: true,
    appId,
    channel,
    uid: parsedUid,
    token: token || null,
    role: input.role,
  };
}

export function classifyAgoraError(err: unknown, isEn = false): string {
  const raw = err instanceof Error ? err.message : String(err || '');
  const lower = raw.toLowerCase();

  if (lower.includes('invalid token') || lower.includes('dynamic key') || lower.includes('token expired')) {
    return isEn
      ? 'Token is invalid, expired, or does not match this channel and UID. Generate a fresh Temp Token per UID in Agora Console -> Manage credentials.'
      : 'Token tidak valid, kedaluwarsa, atau tidak cocok dengan channel & UID ini. Buat Temp Token baru per UID di Agora Console -> Manage credentials.';
  }

  if (lower.includes('invalid vendor key') || lower.includes('can_not_get_gateway_server')) {
    return isEn
      ? 'Agora rejected the App ID or gateway connection. Verify App ID matches project MDy-uc9fu and check whether token authentication is enabled.'
      : 'Agora menolak App ID atau koneksi gateway. Pastikan App ID berasal dari proyek MDy-uc9fu dan periksa apakah autentikasi token aktif.';
  }

  if (lower.includes('permission') || lower.includes('notallowed')) {
    return isEn
      ? 'Camera or microphone permission was denied by the browser. Allow media permissions and try again.'
      : 'Izin kamera atau mikrofon ditolak oleh browser. Aktifkan izin media lalu coba lagi.';
  }

  if (lower.includes('notfound') || lower.includes('device not found')) {
    return isEn
      ? 'No camera or microphone device was detected. Connect a device or join as Audience instead.'
      : 'Perangkat kamera atau mikrofon tidak ditemukan. Sambungkan perangkat atau bergabung sebagai Penonton.';
  }

  if (lower.includes('web_security_restrict') || lower.includes('https')) {
    return isEn
      ? 'Browser blocked media capture because the origin is not secure (use HTTPS or localhost).'
      : 'Browser memblokir akses kamera/mikrofon karena origin tidak aman (gunakan HTTPS atau localhost).';
  }

  if (lower.includes('network') || lower.includes('timeout')) {
    return isEn
      ? 'Network connection to Agora edge failed. Check firewall/VPN and retry.'
      : 'Koneksi jaringan ke server Agora gagal. Periksa koneksi/VPN lalu coba lagi.';
  }

  return raw || (isEn ? 'Failed to connect to Agora Live Broadcast.' : 'Gagal terhubung ke siaran Agora Live.');
}
