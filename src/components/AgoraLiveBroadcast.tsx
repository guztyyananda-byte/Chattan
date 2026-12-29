import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import AgoraRTC, {
  type AudienceLatencyLevelType,
  type IAgoraRTCClient,
  type IAgoraRTCRemoteUser,
  type ICameraVideoTrack,
  type IMicrophoneAudioTrack,
} from 'agora-rtc-sdk-ng';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  Headphones,
  KeyRound,
  Loader2,
  LogOut,
  Mic,
  MicOff,
  Radio,
  ShieldCheck,
  Terminal,
  Tv,
  Users,
  Video,
  VideoOff,
} from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import {
  AGORA_AUDIO_PRESETS,
  AGORA_DEFAULT_AUDIO_PRESET,
  AGORA_DEFAULT_LIVE_CHANNEL,
  AGORA_DEFAULT_VIDEO_PRESET,
  AGORA_LOW_LATENCY_LEVEL,
  AGORA_PROJECT_ID,
  AGORA_ULTRA_LOW_LATENCY_LEVEL,
  AGORA_VIDEO_PRESETS,
  classifyAgoraError,
  getAudienceRoleOptions,
  shouldPublishMedia,
  validateAgoraLiveConfig,
  type AgoraAudienceLatencyLevel,
  type AgoraAudioQualityPreset,
  type AgoraLiveRole,
  type AgoraVideoQualityPreset,
} from '../utils/agoraLive';

type BroadcastStatus = 'idle' | 'joining' | 'live';

interface RemoteHostEntry {
  uid: string | number;
  hasVideo: boolean;
  hasAudio: boolean;
}

const DEFAULT_APP_ID = String(import.meta.env.VITE_AGORA_APP_ID || '').trim();

const CLI_CHECK_COMMANDS = [
  'agora login',
  `agora project use ${AGORA_PROJECT_ID}`,
  'agora project doctor --feature rtc --json',
].join('\n');

export function AgoraLiveBroadcast() {
  const { language } = useLanguage();
  const isEn = language === 'en';

  const [role, setRole] = useState<AgoraLiveRole>('host');
  const [appId, setAppId] = useState(DEFAULT_APP_ID);
  const [channel, setChannel] = useState(AGORA_DEFAULT_LIVE_CHANNEL);
  const [uidInput, setUidInput] = useState('');
  const [token, setToken] = useState('');
  const [showToken, setShowToken] = useState(false);

  const [videoPreset, setVideoPreset] = useState<AgoraVideoQualityPreset>(AGORA_DEFAULT_VIDEO_PRESET);
  const [audioPreset, setAudioPreset] = useState<AgoraAudioQualityPreset>(AGORA_DEFAULT_AUDIO_PRESET);
  const [audienceLatency, setAudienceLatency] = useState<AgoraAudienceLatencyLevel>(AGORA_LOW_LATENCY_LEVEL);

  const [status, setStatus] = useState<BroadcastStatus>('idle');
  const [previewActive, setPreviewActive] = useState(false);
  const [micMuted, setMicMuted] = useState(false);
  const [camMuted, setCamMuted] = useState(false);

  const [localUid, setLocalUid] = useState<string | number | null>(null);
  const [activeRole, setActiveRole] = useState<AgoraLiveRole | null>(null);
  const [activeChannel, setActiveChannel] = useState<string | null>(null);
  const [remoteHosts, setRemoteHosts] = useState<RemoteHostEntry[]>([]);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tokenPrompt, setTokenPrompt] = useState<'will-expire' | 'expired' | null>(null);
  const [renewTokenInput, setRenewTokenInput] = useState('');
  const [renewingToken, setRenewingToken] = useState(false);
  const [copiedCli, setCopiedCli] = useState(false);
  const [remoteMediaConfirmed, setRemoteMediaConfirmed] = useState(false);
  const [showProductionGuide, setShowProductionGuide] = useState(false);

  const clientRef = useRef<IAgoraRTCClient | null>(null);
  const localMicRef = useRef<IMicrophoneAudioTrack | null>(null);
  const localCamRef = useRef<ICameraVideoTrack | null>(null);
  const remoteUsersRef = useRef<Map<string | number, IAgoraRTCRemoteUser>>(new Map());
  const localVideoElRef = useRef<HTMLDivElement | null>(null);
  const remoteVideoElsRef = useRef<Map<string | number, HTMLDivElement>>(new Map());

  const syncRemoteHosts = useCallback(() => {
    const entries: RemoteHostEntry[] = [];
    remoteUsersRef.current.forEach((user, uid) => {
      entries.push({
        uid,
        hasVideo: Boolean(user.videoTrack),
        hasAudio: Boolean(user.audioTrack),
      });
    });
    setRemoteHosts(entries);
  }, []);

  const stopAndCloseLocalTracks = useCallback(() => {
    if (localMicRef.current) {
      localMicRef.current.stop();
      localMicRef.current.close();
      localMicRef.current = null;
    }
    if (localCamRef.current) {
      localCamRef.current.stop();
      localCamRef.current.close();
      localCamRef.current = null;
    }
    setPreviewActive(false);
    setMicMuted(false);
    setCamMuted(false);
  }, []);

  const handleLeave = useCallback(async () => {
    const client = clientRef.current;
    const mic = localMicRef.current;
    const cam = localCamRef.current;

    try {
      if (client) {
        const tracksToUnpublish = [mic, cam].filter(
          (t): t is IMicrophoneAudioTrack | ICameraVideoTrack => Boolean(t),
        );
        if (tracksToUnpublish.length > 0) {
          await client.unpublish(tracksToUnpublish).catch(() => undefined);
        }
        client.removeAllListeners();
        await client.leave().catch(() => undefined);
        clientRef.current = null;
      }
      stopAndCloseLocalTracks();
    } finally {
      remoteUsersRef.current.clear();
      remoteVideoElsRef.current.clear();
      setRemoteHosts([]);
      setLocalUid(null);
      setActiveRole(null);
      setActiveChannel(null);
      setTokenPrompt(null);
      setRenewTokenInput('');
      setStatus('idle');
    }
  }, [stopAndCloseLocalTracks]);

  // Ensure tracks and RTC client are disposed cleanly on unmount
  useEffect(() => {
    return () => {
      const client = clientRef.current;
      if (client) {
        client.removeAllListeners();
        void client.leave().catch(() => undefined);
        clientRef.current = null;
      }
      if (localMicRef.current) {
        localMicRef.current.stop();
        localMicRef.current.close();
        localMicRef.current = null;
      }
      if (localCamRef.current) {
        localCamRef.current.stop();
        localCamRef.current.close();
        localCamRef.current = null;
      }
      remoteUsersRef.current.clear();
      remoteVideoElsRef.current.clear();
    };
  }, []);

  // Re-attach local camera preview whenever container mounts while track exists
  useEffect(() => {
    if (localCamRef.current && localVideoElRef.current && !camMuted) {
      localCamRef.current.play(localVideoElRef.current);
    }
  }, [previewActive, status, activeRole, camMuted]);

  // Re-attach remote video tracks whenever remote host containers render
  useEffect(() => {
    remoteHosts.forEach((entry) => {
      const user = remoteUsersRef.current.get(entry.uid);
      const container = remoteVideoElsRef.current.get(entry.uid);
      if (user?.videoTrack && container) {
        user.videoTrack.play(container);
      }
    });
  }, [remoteHosts]);

  const handleTogglePreview = async () => {
    setError(null);
    setNotice(null);
    if (status === 'live') return;

    if (previewActive) {
      stopAndCloseLocalTracks();
      return;
    }

    try {
      const [micTrack, camTrack] = await AgoraRTC.createMicrophoneAndCameraTracks(
        { encoderConfig: audioPreset, AEC: true, ANS: true, AGC: true },
        { encoderConfig: videoPreset },
      );
      localMicRef.current = micTrack;
      localCamRef.current = camTrack;
      setMicMuted(false);
      setCamMuted(false);
      setPreviewActive(true);
      if (localVideoElRef.current) {
        camTrack.play(localVideoElRef.current);
      }
    } catch (err) {
      stopAndCloseLocalTracks();
      setError(classifyAgoraError(err, isEn));
    }
  };

  const handleJoin = async (e?: FormEvent) => {
    e?.preventDefault();
    setError(null);
    setNotice(null);
    setTokenPrompt(null);

    const validated = validateAgoraLiveConfig(
      { appId, channel, uidInput, token, role },
      isEn,
    );
    if (!validated.ok) {
      setError(validated.error);
      return;
    }

    // If joining as audience, immediately release any host preview tracks so nothing local is held
    if (!shouldPublishMedia(validated.role)) {
      stopAndCloseLocalTracks();
    }

    setStatus('joining');

    try {
      const client = AgoraRTC.createClient({ mode: 'live', codec: 'vp8' });
      clientRef.current = client;

      client.on('user-published', async (user, mediaType) => {
        try {
          await client.subscribe(user, mediaType);
          remoteUsersRef.current.set(user.uid, user);
          if (mediaType === 'audio' && user.audioTrack) {
            user.audioTrack.play();
          }
          syncRemoteHosts();
          if (mediaType === 'video' && user.videoTrack) {
            const target = remoteVideoElsRef.current.get(user.uid);
            if (target) {
              user.videoTrack.play(target);
            }
          }
        } catch (subErr) {
          setNotice(classifyAgoraError(subErr, isEn));
        }
      });

      client.on('user-unpublished', (user, mediaType) => {
        const existing = remoteUsersRef.current.get(user.uid);
        if (existing) {
          if (mediaType === 'audio' && existing.audioTrack) {
            existing.audioTrack.stop();
          }
          if (mediaType === 'video' && existing.videoTrack) {
            existing.videoTrack.stop();
          }
          if (!user.hasVideo && !user.hasAudio) {
            remoteUsersRef.current.delete(user.uid);
          }
        }
        syncRemoteHosts();
      });

      client.on('user-left', (user) => {
        remoteUsersRef.current.delete(user.uid);
        remoteVideoElsRef.current.delete(user.uid);
        syncRemoteHosts();
      });

      client.on('token-privilege-will-expire', () => {
        setTokenPrompt('will-expire');
        setNotice(
          isEn
            ? 'Temp Token is about to expire. Paste a renewed token below to stay connected.'
            : 'Temp Token akan segera kedaluwarsa. Tempel token baru di bawah agar siaran tidak terputus.',
        );
      });

      client.on('token-privilege-did-expire', () => {
        setTokenPrompt('expired');
        setNotice(
          isEn
            ? 'Temp Token has expired. Renew your token immediately or leave the channel.'
            : 'Temp Token telah kedaluwarsa. Perbarui token sekarang atau keluar dari channel.',
        );
      });

      if (shouldPublishMedia(validated.role)) {
        await client.setClientRole('host');
      } else {
        const audienceOptions = getAudienceRoleOptions(audienceLatency);
        await client.setClientRole('audience', {
          level: audienceOptions.level as AudienceLatencyLevelType,
        });
      }

      const joinedUid = await client.join(
        validated.appId,
        validated.channel,
        validated.token,
        validated.uid,
      );

      setLocalUid(joinedUid);
      setActiveRole(validated.role);
      setActiveChannel(validated.channel);

      if (shouldPublishMedia(validated.role)) {
        let micTrack = localMicRef.current;
        let camTrack = localCamRef.current;
        if (!micTrack || !camTrack) {
          const tracks = await AgoraRTC.createMicrophoneAndCameraTracks(
            { encoderConfig: audioPreset, AEC: true, ANS: true, AGC: true },
            { encoderConfig: videoPreset },
          );
          micTrack = tracks[0];
          camTrack = tracks[1];
          localMicRef.current = micTrack;
          localCamRef.current = camTrack;
          setMicMuted(false);
          setCamMuted(false);
        }
        setPreviewActive(true);
        if (localVideoElRef.current) {
          camTrack.play(localVideoElRef.current);
        }
        await client.publish([micTrack, camTrack]);
      }

      setStatus('live');
      setNotice(
        shouldPublishMedia(validated.role)
          ? isEn
            ? 'Host stream published. Open a second browser tab/device as Audience with a separate UID & Temp Token to confirm remote audio/video.'
            : 'Siaran Host sedang dipublikasikan. Buka tab/perangkat kedua sebagai Penonton dengan UID & Temp Token berbeda untuk mengonfirmasi audio/video jarak jauh.'
          : isEn
            ? 'Joined as low-latency Audience (receive only). No camera or microphone tracks are published.'
            : 'Bergabung sebagai Penonton latensi rendah (hanya menerima). Tidak ada kamera atau mikrofon yang dipublikasikan.',
      );
    } catch (err) {
      await handleLeave();
      setError(classifyAgoraError(err, isEn));
    }
  };

  const handleToggleMic = async () => {
    const track = localMicRef.current;
    if (!track) return;
    const next = !micMuted;
    await track.setMuted(next);
    setMicMuted(next);
  };

  const handleToggleCam = async () => {
    const track = localCamRef.current;
    if (!track) return;
    const next = !camMuted;
    await track.setMuted(next);
    setCamMuted(next);
    if (!next && localVideoElRef.current) {
      track.play(localVideoElRef.current);
    }
  };

  const handleVideoPresetChange = async (nextPreset: AgoraVideoQualityPreset) => {
    setVideoPreset(nextPreset);
    const cam = localCamRef.current;
    if (!cam) return;
    try {
      await cam.setEncoderConfiguration(nextPreset);
      setNotice(
        isEn
          ? `Video quality switched to ${nextPreset.replace('_2', '').toUpperCase()} (30 fps).`
          : `Kualitas video diubah ke ${nextPreset.replace('_2', '').toUpperCase()} (30 fps).`,
      );
    } catch (err) {
      setError(classifyAgoraError(err, isEn));
    }
  };

  const handleRenewToken = async (e: FormEvent) => {
    e.preventDefault();
    const client = clientRef.current;
    const clean = renewTokenInput.trim();
    if (!client || !clean) {
      setError(
        isEn
          ? 'Paste a valid renewed token before submitting.'
          : 'Tempel token baru yang valid terlebih dahulu.',
      );
      return;
    }
    setRenewingToken(true);
    setError(null);
    try {
      await client.renewToken(clean);
      setTokenPrompt(null);
      setRenewTokenInput('');
      setNotice(
        isEn
          ? 'Token renewed successfully without leaving the broadcast.'
          : 'Token berhasil diperbarui tanpa keluar dari siaran.',
      );
    } catch (err) {
      setError(classifyAgoraError(err, isEn));
    } finally {
      setRenewingToken(false);
    }
  };

  const handleCopyCli = async () => {
    try {
      await navigator.clipboard.writeText(CLI_CHECK_COMMANDS);
      setCopiedCli(true);
      window.setTimeout(() => setCopiedCli(false), 2000);
    } catch {
      setNotice(isEn ? 'Select and copy the commands manually.' : 'Pilih dan salin perintah secara manual.');
    }
  };

  const isHostActive = status === 'live' && activeRole === 'host';
  const isAudienceActive = status === 'live' && activeRole === 'audience';

  return (
    <div className="space-y-4">
      {/* Header & profile badge */}
      <section className="ios-grouped-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[16px] font-semibold text-[#000000] dark:text-white flex items-center gap-2">
                <Radio className="h-4.5 w-4.5 text-[#FF3B30]" />
                {isEn ? 'Agora Live Broadcast (Audio & Video)' : 'Siaran Agora Live (Audio & Video)'}
              </h2>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold shrink-0 ${
                  isHostActive
                    ? 'bg-[#FF3B30]/15 text-[#FF3B30]'
                    : isAudienceActive
                      ? 'bg-[#007AFF]/15 text-[#007AFF] dark:text-[#0A84FF]'
                      : 'bg-[#767680]/12 dark:bg-[#2C2C2E] text-[#6D6D72] dark:text-[#AEAEB2]'
                }`}
              >
                {isHostActive
                  ? isEn
                    ? 'HOST · LIVE'
                    : 'HOST · SIARAN'
                  : isAudienceActive
                    ? isEn
                      ? `AUDIENCE · ${audienceLatency === AGORA_ULTRA_LOW_LATENCY_LEVEL ? 'ULTRA-LOW' : 'LOW'} LATENCY (L${audienceLatency})`
                      : `PENONTON · LATENSI ${audienceLatency === AGORA_ULTRA_LOW_LATENCY_LEVEL ? 'ULTRA-RENDAH' : 'RENDAH'} (L${audienceLatency})`
                    : status === 'joining'
                      ? isEn
                        ? 'CONNECTING...'
                        : 'MENYAMBUNG...'
                      : isEn
                        ? 'MODE: LIVE · VP8'
                        : 'MODE: LIVE · VP8'}
              </span>
            </div>
            <p className="mt-1 text-[12px] text-[#8E8E93] leading-relaxed">
              {isEn
                ? `Agora Web SDK 4.x · Console project ${AGORA_PROJECT_ID} (global region). Hosts publish camera & mic; Audience subscribes at low latency without publishing.`
                : `Agora Web SDK 4.x · Proyek Console ${AGORA_PROJECT_ID} (region global). Host mempublikasikan kamera & mikrofon; Penonton menonton latensi rendah tanpa mempublikasikan media.`}
            </p>
          </div>
          {status === 'live' && activeChannel && (
            <div className="rounded-[10px] bg-[#F2F2F7] dark:bg-[#2C2C2E] px-3 py-1.5 text-[11.5px] font-mono text-[#3C3C43] dark:text-[#EBEBF5]">
              {activeChannel} · UID {localUid ?? '-'}
            </div>
          )}
        </div>

        {/* Honest CLI & Project Readiness Notice */}
        <div className="rounded-[12px] border border-amber-500/25 bg-amber-500/10 p-3.5 text-[12px] text-amber-900 dark:text-amber-100 space-y-2.5">
          <div className="flex items-start gap-2.5">
            <Terminal className="h-4 w-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-300" />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="font-semibold">
                {isEn
                  ? `Project Readiness (${AGORA_PROJECT_ID}): CLI check needed locally`
                  : `Kesiapan Proyek (${AGORA_PROJECT_ID}): Cek CLI di komputer lokal`}
              </p>
              <p className="opacity-90 leading-relaxed">
                {isEn
                  ? 'The `agora` CLI is not installed in this sandbox container, so project selection and RTC doctor checks could not run automatically here. Run these outside any existing `.agora`-bound workspace:'
                  : 'CLI `agora` tidak tersedia di sandbox ini, sehingga verifikasi proyek dan doctor RTC tidak dapat dijalankan otomatis di sini. Jalankan perintah berikut di luar workspace yang terikat `.agora`:'}
              </p>
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 rounded-[9px] bg-black/8 dark:bg-black/35 px-3 py-2 font-mono text-[11.5px] overflow-x-auto">
            <pre className="whitespace-pre leading-snug">{CLI_CHECK_COMMANDS}</pre>
            <button
              type="button"
              onClick={() => void handleCopyCli()}
              className="shrink-0 inline-flex items-center gap-1 rounded-[7px] bg-white/80 dark:bg-[#2C2C2E] px-2.5 py-1.5 text-[11px] font-sans font-medium text-[#1C1C1E] dark:text-white cursor-pointer hover:opacity-90"
            >
              {copiedCli ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedCli ? (isEn ? 'Copied' : 'Disalin') : isEn ? 'Copy' : 'Salin'}
            </button>
          </div>
        </div>

        {/* Role Selector */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            disabled={status !== 'idle'}
            onClick={() => {
              setRole('host');
              setError(null);
            }}
            className={`text-left rounded-[12px] border p-3.5 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
              role === 'host'
                ? 'border-[#FF3B30] bg-[#FF3B30]/8 dark:bg-[#FF3B30]/14'
                : 'border-[#E5E5EA] dark:border-[#38383A] bg-[#F9F9FB] dark:bg-[#1C1C1E]/60 hover:bg-[#F2F2F7] dark:hover:bg-[#2C2C2E]'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-[13.5px] font-semibold text-[#000000] dark:text-white">
                <Video className="h-4 w-4 text-[#FF3B30]" />
                {isEn ? 'Host (Broadcaster)' : 'Host (Penyiar)'}
              </span>
              {role === 'host' && <CheckCircle2 className="h-4 w-4 text-[#FF3B30]" />}
            </div>
            <p className="mt-1 text-[11.5px] text-[#6D6D72] dark:text-[#AEAEB2]">
              {isEn
                ? 'Publishes live camera video and microphone audio with local preview.'
                : 'Mempublikasikan video kamera & audio mikrofon secara langsung.'}
            </p>
          </button>

          <button
            type="button"
            disabled={status !== 'idle'}
            onClick={() => {
              setRole('audience');
              if (previewActive) stopAndCloseLocalTracks();
              setError(null);
            }}
            className={`text-left rounded-[12px] border p-3.5 transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
              role === 'audience'
                ? 'border-[#007AFF] bg-[#007AFF]/8 dark:bg-[#0A84FF]/14'
                : 'border-[#E5E5EA] dark:border-[#38383A] bg-[#F9F9FB] dark:bg-[#1C1C1E]/60 hover:bg-[#F2F2F7] dark:hover:bg-[#2C2C2E]'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-2 text-[13.5px] font-semibold text-[#000000] dark:text-white">
                <Headphones className="h-4 w-4 text-[#007AFF] dark:text-[#0A84FF]" />
                {isEn ? 'Audience (Low Latency)' : 'Penonton (Latensi Rendah)'}
              </span>
              {role === 'audience' && <CheckCircle2 className="h-4 w-4 text-[#007AFF] dark:text-[#0A84FF]" />}
            </div>
            <p className="mt-1 text-[11.5px] text-[#6D6D72] dark:text-[#AEAEB2]">
              {isEn
                ? `Receives broadcast only (level ${AGORA_LOW_LATENCY_LEVEL}). Never publishes camera or mic.`
                : `Hanya menerima siaran (level ${AGORA_LOW_LATENCY_LEVEL}). Tidak pernah mempublikasikan kamera/mik.`}
            </p>
          </button>
        </div>

        {/* Credentials form */}
        <form onSubmit={(e) => void handleJoin(e)} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-[11.5px] font-medium text-[#6D6D72] dark:text-[#AEAEB2]">
                Agora App ID (32-char) *
              </span>
              <input
                type="text"
                autoComplete="off"
                spellCheck={false}
                disabled={status !== 'idle'}
                value={appId}
                onChange={(e) => setAppId(e.target.value)}
                placeholder={isEn ? '32-char hex App ID (not MDy-uc9fu)' : 'App ID 32 karakter hex (bukan MDy-uc9fu)'}
                className="w-full h-10 rounded-[10px] border border-[#E5E5EA] dark:border-[#38383A] bg-white dark:bg-[#1C1C1E] px-3 text-[13px] font-mono text-[#000000] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007AFF]/40 disabled:opacity-60"
              />
              <span className="block text-[10.5px] text-[#8E8E93] leading-snug">
                {isEn
                  ? `${AGORA_PROJECT_ID} is your Console Project ID — copy the 32-char App ID inside Manage credentials.`
                  : `${AGORA_PROJECT_ID} adalah Project ID Console — salin App ID 32 karakter di Manage credentials.`}
              </span>
            </label>

            <label className="block space-y-1">
              <span className="text-[11.5px] font-medium text-[#6D6D72] dark:text-[#AEAEB2]">
                {isEn ? 'Channel Name *' : 'Nama Channel *'}
              </span>
              <input
                type="text"
                autoComplete="off"
                spellCheck={false}
                disabled={status !== 'idle'}
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
                placeholder="obrol-live"
                className="w-full h-10 rounded-[10px] border border-[#E5E5EA] dark:border-[#38383A] bg-white dark:bg-[#1C1C1E] px-3 text-[13px] font-mono text-[#000000] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007AFF]/40 disabled:opacity-60"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[11.5px] font-medium text-[#6D6D72] dark:text-[#AEAEB2]">
                {isEn ? 'RTC UID (optional numeric)' : 'RTC UID (opsional, angka)'}
              </span>
              <input
                type="text"
                inputMode="numeric"
                autoComplete="off"
                disabled={status !== 'idle'}
                value={uidInput}
                onChange={(e) => setUidInput(e.target.value)}
                placeholder={isEn ? 'Must match Temp Token UID (e.g. 1001)' : 'Harus sama dengan UID token (mis. 1001)'}
                className="w-full h-10 rounded-[10px] border border-[#E5E5EA] dark:border-[#38383A] bg-white dark:bg-[#1C1C1E] px-3 text-[13px] font-mono text-[#000000] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007AFF]/40 disabled:opacity-60"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[11.5px] font-medium text-[#6D6D72] dark:text-[#AEAEB2]">
                {isEn ? 'Temp Token (not saved to storage)' : 'Temp Token (tidak disimpan di browser)'}
              </span>
              <div className="relative">
                <input
                  type={showToken ? 'text' : 'password'}
                  autoComplete="off"
                  spellCheck={false}
                  disabled={status !== 'idle'}
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder={isEn ? 'Paste Agora Console Temp Token' : 'Tempel Temp Token dari Agora Console'}
                  className="w-full h-10 rounded-[10px] border border-[#E5E5EA] dark:border-[#38383A] bg-white dark:bg-[#1C1C1E] pl-3 pr-10 text-[13px] font-mono text-[#000000] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007AFF]/40 disabled:opacity-60"
                />
                <button
                  type="button"
                  onClick={() => setShowToken((v) => !v)}
                  aria-label={showToken ? 'Hide token' : 'Show token'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-[#8E8E93] hover:text-[#3C3C43] dark:hover:text-white cursor-pointer"
                >
                  {showToken ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </label>
          </div>

          {/* Broadcast Quality / Latency Settings */}
          <div className="rounded-[12px] bg-[#F2F2F7] dark:bg-[#2C2C2E]/75 p-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
            {role === 'host' ? (
              <>
                <label className="block space-y-1">
                  <span className="text-[11.5px] font-medium text-[#3C3C43] dark:text-[#EBEBF5]">
                    {isEn ? 'Video Quality (live switchable)' : 'Kualitas Video (bisa diubah saat live)'}
                  </span>
                  <select
                    value={videoPreset}
                    onChange={(e) => void handleVideoPresetChange(e.target.value as AgoraVideoQualityPreset)}
                    className="w-full h-9 rounded-[9px] border border-[#D1D1D6] dark:border-[#48484A] bg-white dark:bg-[#1C1C1E] px-2.5 text-[12.5px] text-[#000000] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007AFF]/40"
                  >
                    {AGORA_VIDEO_PRESETS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {isEn ? opt.labelEn : opt.labelId} — {opt.detail}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-[11.5px] font-medium text-[#3C3C43] dark:text-[#EBEBF5]">
                    {isEn ? 'Audio Quality (AEC / ANS / AGC on)' : 'Kualitas Audio (Echo/Noise Reduction aktif)'}
                  </span>
                  <select
                    disabled={status !== 'idle' || previewActive}
                    value={audioPreset}
                    onChange={(e) => setAudioPreset(e.target.value as AgoraAudioQualityPreset)}
                    className="w-full h-9 rounded-[9px] border border-[#D1D1D6] dark:border-[#48484A] bg-white dark:bg-[#1C1C1E] px-2.5 text-[12.5px] text-[#000000] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007AFF]/40 disabled:opacity-60"
                  >
                    {AGORA_AUDIO_PRESETS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {isEn ? opt.labelEn : opt.labelId} — {opt.detail}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            ) : (
              <label className="block space-y-1 sm:col-span-2">
                <span className="text-[11.5px] font-medium text-[#3C3C43] dark:text-[#EBEBF5]">
                  {isEn ? 'Audience Latency Mode' : 'Mode Latensi Penonton'}
                </span>
                <select
                  disabled={status !== 'idle'}
                  value={audienceLatency}
                  onChange={(e) => setAudienceLatency(Number(e.target.value) as AgoraAudienceLatencyLevel)}
                  className="w-full h-9 rounded-[9px] border border-[#D1D1D6] dark:border-[#48484A] bg-white dark:bg-[#1C1C1E] px-2.5 text-[12.5px] text-[#000000] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#007AFF]/40 disabled:opacity-60"
                >
                  <option value={AGORA_LOW_LATENCY_LEVEL}>
                    {isEn
                      ? 'Level 1 — Low Latency (smooth HD broadcast)'
                      : 'Level 1 — Latensi Rendah (siaran HD stabil)'}
                  </option>
                  <option value={AGORA_ULTRA_LOW_LATENCY_LEVEL}>
                    {isEn
                      ? 'Level 2 — Ultra-Low Latency (real-time interactive)'
                      : 'Level 2 — Latensi Ultra-Rendah (interaksi real-time)'}
                  </option>
                </select>
              </label>
            )}
          </div>

          <p className="text-[11.5px] text-[#8E8E93] flex items-start gap-1.5 leading-relaxed">
            <KeyRound className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            <span>
              {isEn
                ? 'First test: open Agora Console -> Manage credentials -> Generate Temp Token. Create one token per UID when testing Host and Audience in two tabs.'
                : 'Uji pertama: buka Agora Console -> Manage credentials -> Generate Temp Token. Buat satu token per UID saat menguji Host & Penonton di dua tab.'}
            </span>
          </p>

          {/* Action buttons */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {status === 'idle' && role === 'host' && (
              <button
                type="button"
                onClick={() => void handleTogglePreview()}
                className="h-10 inline-flex items-center gap-1.5 rounded-[10px] border border-[#D1D1D6] dark:border-[#48484A] bg-white dark:bg-[#2C2C2E] px-3.5 text-[13px] font-medium text-[#000000] dark:text-white hover:bg-[#F2F2F7] dark:hover:bg-[#3A3A3C] cursor-pointer"
              >
                {previewActive ? <CameraOff className="h-4 w-4" /> : <Camera className="h-4 w-4" />}
                {previewActive
                  ? isEn
                    ? 'Stop Preview'
                    : 'Hentikan Preview'
                  : isEn
                    ? 'Preview Camera'
                    : 'Preview Kamera'}
              </button>
            )}

            {status === 'idle' ? (
              <button
                type="submit"
                className={`h-10 inline-flex items-center gap-2 rounded-[10px] px-4 text-[13px] font-semibold text-white cursor-pointer shadow-sm transition-opacity hover:opacity-90 ${
                  role === 'host' ? 'bg-[#FF3B30]' : 'bg-[#007AFF]'
                }`}
              >
                {role === 'host' ? <Radio className="h-4 w-4" /> : <Tv className="h-4 w-4" />}
                {role === 'host'
                  ? isEn
                    ? 'Go Live as Host'
                    : 'Mulai Siaran (Host)'
                  : isEn
                    ? 'Join as Audience'
                    : 'Masuk sebagai Penonton'}
              </button>
            ) : status === 'joining' ? (
              <button
                type="button"
                disabled
                className="h-10 inline-flex items-center gap-2 rounded-[10px] bg-[#8E8E93] px-4 text-[13px] font-semibold text-white opacity-80"
              >
                <Loader2 className="h-4 w-4 animate-spin" />
                {isEn ? 'Joining...' : 'Menyambungkan...'}
              </button>
            ) : (
              <>
                {isHostActive && (
                  <>
                    <button
                      type="button"
                      onClick={() => void handleToggleMic()}
                      className={`h-10 inline-flex items-center gap-1.5 rounded-[10px] px-3.5 text-[13px] font-medium cursor-pointer ${
                        micMuted
                          ? 'bg-amber-500 text-white'
                          : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-[#000000] dark:text-white'
                      }`}
                    >
                      {micMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                      {micMuted
                        ? isEn
                          ? 'Unmute Mic'
                          : 'Aktifkan Mik'
                        : isEn
                          ? 'Mute Mic'
                          : 'Bisukan Mik'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleCam()}
                      className={`h-10 inline-flex items-center gap-1.5 rounded-[10px] px-3.5 text-[13px] font-medium cursor-pointer ${
                        camMuted
                          ? 'bg-amber-500 text-white'
                          : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-[#000000] dark:text-white'
                      }`}
                    >
                      {camMuted ? <VideoOff className="h-4 w-4" /> : <Video className="h-4 w-4" />}
                      {camMuted
                        ? isEn
                          ? 'Show Camera'
                          : 'Nyalakan Kamera'
                        : isEn
                          ? 'Hide Camera'
                          : 'Matikan Kamera'}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => void handleLeave()}
                  className="h-10 inline-flex items-center gap-1.5 rounded-[10px] bg-[#FF3B30] px-4 text-[13px] font-semibold text-white cursor-pointer hover:opacity-90"
                >
                  <LogOut className="h-4 w-4" />
                  {isEn ? 'Leave Broadcast' : 'Keluar Siaran'}
                </button>
              </>
            )}
          </div>
        </form>

        {/* Inline error / notice */}
        {error && (
          <div className="rounded-[10px] border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/60 px-3 py-2 text-[12px] text-red-700 dark:text-red-300 flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div className="rounded-[10px] border border-sky-300/60 dark:border-sky-800 bg-sky-50/80 dark:bg-sky-950/40 px-3 py-2 text-[12px] text-sky-900 dark:text-sky-200">
            {notice}
          </div>
        )}

        {/* Token renewal banner */}
        {status === 'live' && tokenPrompt && (
          <form
            onSubmit={(e) => void handleRenewToken(e)}
            className="rounded-[12px] border border-amber-500/40 bg-amber-500/10 p-3 flex flex-col sm:flex-row gap-2 items-stretch sm:items-center"
          >
            <input
              type="password"
              value={renewTokenInput}
              onChange={(e) => setRenewTokenInput(e.target.value)}
              placeholder={
                tokenPrompt === 'expired'
                  ? isEn
                    ? 'Token expired — paste new token'
                    : 'Token kedaluwarsa — tempel token baru'
                  : isEn
                    ? 'Paste renewed token'
                    : 'Tempel token perpanjangan'
              }
              className="flex-1 h-9 rounded-[8px] border border-amber-500/40 bg-white dark:bg-[#1C1C1E] px-3 text-[12.5px] font-mono text-[#000000] dark:text-white"
            />
            <button
              type="submit"
              disabled={renewingToken}
              className="h-9 rounded-[8px] bg-amber-600 px-3.5 text-[12.5px] font-semibold text-white cursor-pointer disabled:opacity-60"
            >
              {renewingToken
                ? isEn
                  ? 'Renewing...'
                  : 'Memperbarui...'
                : isEn
                  ? 'Renew Token'
                  : 'Perbarui Token'}
            </button>
          </form>
        )}
      </section>

      {/* Media Stage: Host Preview & Audience Player */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Host Local Preview */}
        <section className="ios-grouped-card overflow-hidden flex flex-col">
          <div className="px-4 py-2.5 border-b border-[#E5E5EA] dark:border-[#2C2C2E] flex items-center justify-between gap-2">
            <span className="text-[12.5px] font-semibold text-[#000000] dark:text-white flex items-center gap-1.5">
              <Video className="h-3.5 w-3.5 text-[#FF3B30]" />
              {isEn ? 'Host Preview (Local)' : 'Preview Host (Lokal)'}
            </span>
            <span className="text-[11px] text-[#8E8E93]">
              {isHostActive
                ? isEn
                  ? 'Publishing A/V'
                  : 'Mempublikasikan A/V'
                : previewActive
                  ? isEn
                    ? 'Local preview only'
                    : 'Preview lokal saja'
                  : isEn
                    ? 'Standby'
                    : 'Siaga'}
            </span>
          </div>
          <div className="relative aspect-video bg-[#111216] w-full">
            <div ref={localVideoElRef} className="w-full h-full" />
            {(!previewActive || camMuted) && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-4 text-white/75 bg-[#111216]/90">
                {camMuted && previewActive ? (
                  <>
                    <VideoOff className="h-8 w-8 mb-2 opacity-70" />
                    <p className="text-[12.5px] font-medium">
                      {isEn ? 'Host camera is muted' : 'Kamera Host dimatikan'}
                    </p>
                  </>
                ) : (
                  <>
                    <Camera className="h-8 w-8 mb-2 opacity-60" />
                    <p className="text-[12.5px]">
                      {role === 'audience'
                        ? isEn
                          ? 'Audience mode does not open or publish local camera.'
                          : 'Mode Penonton tidak membuka atau mempublikasikan kamera lokal.'
                        : isEn
                          ? 'Click "Preview Camera" or "Go Live as Host" to start local video.'
                          : 'Klik "Preview Kamera" atau "Mulai Siaran (Host)" untuk menampilkan video lokal.'}
                    </p>
                  </>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Audience Remote Player */}
        <section className="ios-grouped-card overflow-hidden flex flex-col">
          <div className="px-4 py-2.5 border-b border-[#E5E5EA] dark:border-[#2C2C2E] flex items-center justify-between gap-2">
            <span className="text-[12.5px] font-semibold text-[#000000] dark:text-white flex items-center gap-1.5">
              <Tv className="h-3.5 w-3.5 text-[#007AFF] dark:text-[#0A84FF]" />
              {isEn ? 'Audience Player (Remote Host)' : 'Pemutar Penonton (Host Remote)'}
            </span>
            <span className="text-[11px] text-[#8E8E93] inline-flex items-center gap-1">
              <Users className="h-3 w-3" />
              {remoteHosts.length}
            </span>
          </div>

          {remoteHosts.length === 0 ? (
            <div className="relative aspect-video bg-[#111216] w-full flex flex-col items-center justify-center text-center px-4 text-white/75">
              <Tv className="h-8 w-8 mb-2 opacity-60" />
              <p className="text-[12.5px] font-medium">
                {status === 'live'
                  ? isEn
                    ? 'Waiting for a Host to publish audio & video...'
                    : 'Menunggu Host mempublikasikan audio & video...'
                  : isEn
                    ? 'Remote broadcast stream will appear here after joining.'
                    : 'Siaran Host dari perangkat/tab lain akan tampil di sini setelah bergabung.'}
              </p>
            </div>
          ) : (
            <div
              className={`grid gap-1 bg-[#111216] ${
                remoteHosts.length > 1 ? 'grid-cols-2' : 'grid-cols-1'
              }`}
            >
              {remoteHosts.map((host) => (
                <div key={String(host.uid)} className="relative aspect-video bg-[#111216] overflow-hidden">
                  <div
                    ref={(el) => {
                      if (el) {
                        remoteVideoElsRef.current.set(host.uid, el);
                        const user = remoteUsersRef.current.get(host.uid);
                        if (user?.videoTrack) user.videoTrack.play(el);
                      } else {
                        remoteVideoElsRef.current.delete(host.uid);
                      }
                    }}
                    className="w-full h-full"
                  />
                  {!host.hasVideo && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-white/75 bg-[#111216]/85">
                      <VideoOff className="h-6 w-6 mb-1 opacity-70" />
                      <span className="text-[11.5px]">
                        {isEn ? 'Audio only' : 'Audio saja'}
                      </span>
                    </div>
                  )}
                  <div className="absolute left-2 bottom-2 rounded-[7px] bg-black/65 px-2 py-0.5 text-[11px] font-mono text-white flex items-center gap-1.5">
                    <span>UID {String(host.uid)}</span>
                    {host.hasAudio ? (
                      <Mic className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <MicOff className="h-3 w-3 text-red-400" />
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Explicit 3-stage verification checklist */}
      <section className="ios-grouped-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[13px] font-semibold text-[#000000] dark:text-white flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-[#34C759]" />
            {isEn ? 'Verification Status (No False Claims)' : 'Status Verifikasi (Terpisah & Jujur)'}
          </h3>
          <button
            type="button"
            onClick={() => setShowProductionGuide((v) => !v)}
            className="text-[11.5px] font-medium ios-accent-text cursor-pointer"
          >
            {showProductionGuide
              ? isEn
                ? 'Hide Production Guide'
                : 'Tutup Panduan Produksi'
              : isEn
                ? 'Production Token Guide'
                : 'Panduan Token Produksi'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-[12px]">
          <div className="rounded-[10px] bg-amber-500/10 border border-amber-500/20 p-3 space-y-1">
            <p className="font-semibold text-amber-800 dark:text-amber-200">
              1. {isEn ? 'Project Readiness' : 'Kesiapan Proyek'}
            </p>
            <p className="text-[#3C3C43] dark:text-[#EBEBF5] leading-snug">
              {isEn
                ? `Run \`agora project use ${AGORA_PROJECT_ID}\` & doctor locally (CLI unavailable in sandbox).`
                : `Jalankan \`agora project use ${AGORA_PROJECT_ID}\` & doctor secara lokal (CLI tidak ada di sandbox).`}
            </p>
          </div>

          <div className="rounded-[10px] bg-sky-500/10 border border-sky-500/20 p-3 space-y-1">
            <p className="font-semibold text-sky-800 dark:text-sky-200">
              2. {isEn ? 'App Startup' : 'Status Aplikasi'}
            </p>
            <p className="text-[#3C3C43] dark:text-[#EBEBF5] leading-snug">
              {isEn
                ? 'Live UI ready on port 3000. Build/HTTP 200 does not prove remote media works.'
                : 'UI Live siap di port 3000. Build atau HTTP 200 bukan bukti media remote berhasil.'}
            </p>
          </div>

          <label className="rounded-[10px] bg-emerald-500/10 border border-emerald-500/20 p-3 space-y-1 cursor-pointer">
            <span className="font-semibold text-emerald-800 dark:text-emerald-200 flex items-center gap-1.5">
              <input
                type="checkbox"
                checked={remoteMediaConfirmed}
                onChange={(e) => setRemoteMediaConfirmed(e.target.checked)}
                className="rounded accent-[#34C759]"
              />
              3. {isEn ? 'Remote Media Confirmed' : 'Konfirmasi Media Remote'}
            </span>
            <p className="text-[#3C3C43] dark:text-[#EBEBF5] leading-snug">
              {remoteMediaConfirmed
                ? isEn
                  ? 'Marked confirmed by you after verifying Host A/V from Audience.'
                  : 'Ditandai selesai setelah Anda melihat & mendengar Host dari tab Penonton.'
                : isEn
                  ? 'Check only after Audience receives Host video & audio cleanly.'
                  : 'Centang hanya setelah Penonton menerima video & audio Host dengan jelas.'}
            </p>
          </label>
        </div>

        {showProductionGuide && (
          <div className="rounded-[10px] bg-[#F2F2F7] dark:bg-[#2C2C2E] p-3 text-[11.5px] text-[#3C3C43] dark:text-[#EBEBF5] space-y-1.5 leading-relaxed">
            <p className="font-semibold">
              {isEn ? 'Production Security Checklist:' : 'Daftar Periksa Keamanan Produksi:'}
            </p>
            <ul className="list-disc pl-4 space-y-1">
              <li>
                {isEn
                  ? 'Keep your Agora App Certificate strictly on a trusted backend server — never in client env vars (`VITE_*`), `localStorage`, or Git.'
                  : 'Simpan App Certificate hanya di server backend tepercaya — jangan pernah di variabel client (`VITE_*`), `localStorage`, atau Git.'}
              </li>
              <li>
                {isEn
                  ? 'Deploy an RTC token server endpoint that authenticates the user and issues short-lived tokens bound to channel + UID + role (`host` vs `audience`).'
                  : 'Pasang server token RTC yang memverifikasi pengguna dan menerbitkan token berdurasi pendek per channel + UID + peran (`host` / `audience`).'}
              </li>
              <li>
                {isEn
                  ? 'Call `client.renewToken()` automatically when `token-privilege-will-expire` fires so active broadcasts stay uninterrupted.'
                  : 'Panggil `client.renewToken()` otomatis saat event `token-privilege-will-expire` agar siaran aktif tidak terputus.'}
              </li>
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
