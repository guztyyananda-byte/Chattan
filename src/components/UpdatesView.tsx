import { useCallback, useEffect, useRef, useState, type FormEvent, type PointerEvent } from 'react';
import {
  Check,
  Eraser,
  Eye,
  Globe,
  ImagePlus,
  Loader2,
  Lock,
  Megaphone,
  Mic,
  Music2,
  PenTool,
  PlaySquare,
  Plus,
  Search,
  SendHorizontal,
  Share2,
  Square,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { authFetch } from '../lib/firebase';
import type { ChannelPostDTO, ChannelSummaryDTO, StatusUpdateDTO, UserProfile } from '../types/chat';
import {
  MAX_ATTACHMENT_BYTES,
  STATUS_BG_COLORS,
  formatMessageTime,
  formatRemainingTime,
  isImageMime,
} from '../utils/chatLogic';
import {
  SPOTIFY_CURATED_PRESETS,
  decodeStatusBody,
  encodeStatusBody,
  getStatusFontClass,
  parseSpotifyUrl,
  type StatusAudience,
  type StatusFontStyle,
} from '../utils/spotify';
import { Avatar } from './Avatar';
import { ShortsPlayer } from './ShortsPlayer';
import { SpotifyPlayer } from './SpotifyPlayer';

interface UpdatesViewProps {
  user: UserProfile;
}

type StatusComposerType = 'text' | 'image' | 'video' | 'voice' | 'music' | 'draw';

const STICKER_PALETTE = ['❤️', '🔥', '😂', '✨', '🎧', '🎉', '😍', '🙏', '💯', '☕', '🌙', '🚀'];
const DRAW_COLORS = ['#FFFFFF', '#FF3B30', '#FFCC00', '#34C759', '#007AFF'];
const STATUS_REACT_EMOJIS = ['❤️', '😂', '😮', '🔥', '👏', '🎉'];
const CHANNEL_REACT_EMOJIS = ['👍', '❤️', '🔥', '😂', '😮', '👏'];

const AUDIENCE_OPTIONS: Array<{ key: StatusAudience; labelId: string; labelEn: string }> = [
  { key: 'all', labelId: 'Semua', labelEn: 'Everyone' },
  { key: 'contacts', labelId: 'Kontak Saya', labelEn: 'My Contacts' },
  { key: 'selected', labelId: 'Pilihan Khusus', labelEn: 'Selected' },
  { key: 'only_me', labelId: 'Hanya Saya', labelEn: 'Only Me' },
];

const FONT_OPTIONS: Array<{ key: StatusFontStyle; label: string }> = [
  { key: 'sans', label: 'Modern' },
  { key: 'bold', label: 'Bold' },
  { key: 'serif', label: 'Serif' },
  { key: 'mono', label: 'Mono' },
];

function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file.'));
    reader.readAsDataURL(file);
  });
}

function StatusMediaContent({
  statusId,
  type,
  alt,
}: {
  statusId: number;
  type: string;
  alt: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    let objUrl: string | null = null;
    void (async () => {
      const res = await authFetch(`/api/status/${statusId}/media`);
      if (!res.ok || !active) return;
      objUrl = URL.createObjectURL(await res.blob());
      setUrl(objUrl);
    })();
    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [statusId]);

  if (!url) {
    return (
      <div className="h-44 w-full flex items-center justify-center">
        <Loader2 className="h-5 w-5 animate-spin text-white/70" />
      </div>
    );
  }
  if (type === 'video') {
    return (
      <video
        src={url}
        controls
        playsInline
        className="max-h-[54vh] w-full rounded-[14px] bg-black object-contain"
      />
    );
  }
  if (type === 'voice') {
    return (
      <div className="rounded-[16px] bg-white/15 backdrop-blur-sm p-4 space-y-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-white/90">
          <Mic className="h-4 w-4" /> Status Suara
        </div>
        <audio src={url} controls className="w-full" />
      </div>
    );
  }
  return <img src={url} alt={alt} className="max-h-[54vh] w-full rounded-[14px] object-contain" />;
}

function ChannelPostImage({ postId }: { postId: number }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    let objUrl: string | null = null;
    void (async () => {
      const res = await authFetch(`/api/channel-posts/${postId}/media`);
      if (!res.ok || !active) return;
      objUrl = URL.createObjectURL(await res.blob());
      setUrl(objUrl);
    })();
    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [postId]);
  if (!url) return null;
  return (
    <img
      src={url}
      alt="Media saluran"
      className="max-h-72 w-full rounded-[12px] object-cover border border-black/[0.06] dark:border-white/[0.08]"
    />
  );
}

function audienceLabel(aud: string, isEn: boolean): string {
  const match = AUDIENCE_OPTIONS.find((a) => a.key === aud);
  if (!match) return isEn ? 'Everyone' : 'Semua';
  return isEn ? match.labelEn : match.labelId;
}

export function UpdatesView({ user }: UpdatesViewProps) {
  const { t, language } = useLanguage();
  const isEn = language === 'en';

  const [subTab, setSubTab] = useState<'status' | 'music' | 'shorts' | 'channels'>('status');
  const [statuses, setStatuses] = useState<StatusUpdateDTO[]>([]);
  const [channels, setChannels] = useState<ChannelSummaryDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Status composer state
  const [composeOpen, setComposeOpen] = useState(false);
  const [statusType, setStatusType] = useState<StatusComposerType>('text');
  const [statusText, setStatusText] = useState('');
  const [statusColor, setStatusColor] = useState(STATUS_BG_COLORS[0]);
  const [statusFont, setStatusFont] = useState<StatusFontStyle>('sans');
  const [statusStickers, setStatusStickers] = useState<string[]>([]);
  const [statusAudience, setStatusAudience] = useState<StatusAudience>('all');
  const [statusMediaFile, setStatusMediaFile] = useState<File | null>(null);
  const [statusMusicUrl, setStatusMusicUrl] = useState(SPOTIFY_CURATED_PRESETS[0]!.url);
  const [statusMusicTitle, setStatusMusicTitle] = useState(SPOTIFY_CURATED_PRESETS[0]!.title);
  const [postingStatus, setPostingStatus] = useState(false);

  // Voice status recording
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [voiceBlob, setVoiceBlob] = useState<Blob | null>(null);
  const [voiceSeconds, setVoiceSeconds] = useState(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const voiceChunksRef = useRef<BlobPart[]>([]);
  const voiceTimerRef = useRef<number | null>(null);

  // Drawing status canvas
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [drawColor, setDrawColor] = useState(DRAW_COLORS[0]!);
  const drawingRef = useRef(false);

  // Viewer state
  const [viewingStatus, setViewingStatus] = useState<StatusUpdateDTO | null>(null);
  const [showViewersList, setShowViewersList] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  const imageInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);

  // Channels state
  const [channelQuery, setChannelQuery] = useState('');
  const [channelFilter, setChannelFilter] = useState<'all' | 'following'>('all');
  const [selectedChannel, setSelectedChannel] = useState<ChannelSummaryDTO | null>(null);
  const [channelPosts, setChannelPosts] = useState<ChannelPostDTO[]>([]);
  const [newChannelOpen, setNewChannelOpen] = useState(false);
  const [newChannelName, setNewChannelName] = useState('');
  const [newChannelDesc, setNewChannelDesc] = useState('');
  const [newChannelPrivate, setNewChannelPrivate] = useState(false);
  const [newPostBody, setNewPostBody] = useState('');
  const [newPostImage, setNewPostImage] = useState<File | null>(null);
  const postImageRef = useRef<HTMLInputElement>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (voiceTimerRef.current) window.clearInterval(voiceTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  const loadAll = useCallback(async (q = '') => {
    setLoading(true);
    setError(null);
    try {
      const [sRes, cRes] = await Promise.all([
        authFetch('/api/status'),
        authFetch(`/api/channels${q ? `?q=${encodeURIComponent(q)}` : ''}`),
      ]);
      if (sRes.ok) {
        const sData = (await sRes.json()) as { statuses?: StatusUpdateDTO[] };
        setStatuses(sData.statuses ?? []);
      }
      if (cRes.ok) {
        const cData = (await cRes.json()) as { channels?: ChannelSummaryDTO[] };
        setChannels(cData.channels ?? []);
      }
    } catch {
      setError(isEn ? 'Failed to load updates.' : 'Gagal memuat pembaruan.');
    } finally {
      setLoading(false);
    }
  }, [isEn]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const loadChannelPosts = useCallback(async (channelId: number) => {
    const res = await authFetch(`/api/channels/${channelId}/posts`);
    if (res.ok) {
      const data = (await res.json()) as { posts?: ChannelPostDTO[] };
      setChannelPosts(data.posts ?? []);
    }
  }, []);

  const handleSelectChannel = (ch: ChannelSummaryDTO) => {
    setSelectedChannel(ch);
    void loadChannelPosts(ch.id);
  };

  // Voice recording helpers
  const startVoiceRecording = async () => {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      voiceChunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) voiceChunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        const blob = new Blob(voiceChunksRef.current, { type: rec.mimeType || 'audio/webm' });
        setVoiceBlob(blob);
        stream.getTracks().forEach((tr) => tr.stop());
      };
      mediaRecorderRef.current = rec;
      rec.start();
      setVoiceSeconds(0);
      setRecordingVoice(true);
      voiceTimerRef.current = window.setInterval(() => {
        setVoiceSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setError(isEn ? 'Microphone permission denied.' : 'Izin mikrofon diperlukan untuk merekam status suara.');
    }
  };

  const stopVoiceRecording = () => {
    if (voiceTimerRef.current) {
      window.clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    setRecordingVoice(false);
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  // Drawing canvas helpers
  const initCanvasBackground = useCallback((bgHex: string) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }, []);

  useEffect(() => {
    if (composeOpen && statusType === 'draw') {
      initCanvasBackground(statusColor);
    }
  }, [composeOpen, statusType, statusColor, initCanvasBackground]);

  const handleCanvasDown = (e: PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    drawingRef.current = true;
    ctx.strokeStyle = drawColor;
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const handleCanvasMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const y = ((e.clientY - rect.top) / rect.height) * canvas.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const handleCanvasUp = () => {
    drawingRef.current = false;
  };

  const toggleSticker = (emoji: string) => {
    setStatusStickers((prev) =>
      prev.includes(emoji) ? prev.filter((x) => x !== emoji) : prev.length < 6 ? [...prev, emoji] : prev,
    );
  };

  const resetComposer = () => {
    setStatusText('');
    setStatusStickers([]);
    setStatusMediaFile(null);
    setVoiceBlob(null);
    setVoiceSeconds(0);
    setStatusFont('sans');
    setStatusAudience('all');
    setComposeOpen(false);
  };

  const handleCreateStatus = async (e: FormEvent) => {
    e.preventDefault();
    setPostingStatus(true);
    setError(null);
    try {
      const encodedText = encodeStatusBody({
        text: statusText.trim(),
        font: statusFont,
        stickers: statusStickers,
        musicUrl: statusType === 'music' ? statusMusicUrl.trim() : undefined,
        musicTitle: statusType === 'music' ? statusMusicTitle.trim() : undefined,
      });

      let payload: Record<string, unknown> = {
        type: statusType === 'draw' ? 'image' : statusType,
        body: encodedText,
        bgColor: statusColor,
        audience: statusAudience,
      };

      if (statusType === 'image') {
        if (!statusMediaFile) {
          setError(isEn ? 'Choose an image first.' : 'Pilih foto terlebih dahulu.');
          return;
        }
        payload = {
          ...payload,
          mediaMime: statusMediaFile.type,
          base64Data: await fileToBase64(statusMediaFile),
        };
      } else if (statusType === 'video') {
        if (!statusMediaFile) {
          setError(isEn ? 'Choose a short video first.' : 'Pilih video pendek terlebih dahulu.');
          return;
        }
        payload = {
          ...payload,
          mediaMime: statusMediaFile.type || 'video/mp4',
          base64Data: await fileToBase64(statusMediaFile),
        };
      } else if (statusType === 'voice') {
        if (!voiceBlob) {
          setError(isEn ? 'Record a voice note first.' : 'Rekam suara terlebih dahulu.');
          return;
        }
        payload = {
          ...payload,
          mediaMime: voiceBlob.type || 'audio/webm',
          base64Data: await fileToBase64(voiceBlob),
        };
      } else if (statusType === 'draw') {
        const canvas = canvasRef.current;
        if (!canvas) return;
        payload = {
          ...payload,
          type: 'image',
          mediaMime: 'image/png',
          base64Data: canvas.toDataURL('image/png'),
        };
      } else if (statusType === 'music') {
        if (!parseSpotifyUrl(statusMusicUrl)) {
          setError(isEn ? 'Enter a valid open.spotify.com link.' : 'Masukkan link open.spotify.com yang valid.');
          return;
        }
      } else if (!statusText.trim()) {
        setError(isEn ? 'Write something first.' : 'Tulis teks status terlebih dahulu.');
        return;
      }

      const res = await authFetch('/api/status', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || (isEn ? 'Failed to post status.' : 'Gagal membuat status.'));
        return;
      }
      resetComposer();
      notify(isEn ? 'Status shared!' : 'Status berhasil dibagikan!');
      await loadAll(channelQuery);
    } finally {
      setPostingStatus(false);
    }
  };

  const handleOpenStatus = async (st: StatusUpdateDTO) => {
    setViewingStatus(st);
    setShowViewersList(false);
    setReplyText('');
    if (st.userId !== user.id) {
      await authFetch(`/api/status/${st.id}/view`, { method: 'POST' });
      setStatuses((prev) =>
        prev.map((x) => (x.id === st.id ? { ...x, viewedByMe: true } : x)),
      );
    }
  };

  const handleReactStatus = async (statusId: number, emoji: string) => {
    await authFetch(`/api/status/${statusId}/react`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    });
    await loadAll(channelQuery);
    setViewingStatus((cur) => (cur && cur.id === statusId ? { ...cur, myReaction: emoji } : cur));
    notify(isEn ? `Reacted ${emoji}` : `Reaksi ${emoji} terkirim`);
  };

  const handleReplyStatus = async (e: FormEvent) => {
    e.preventDefault();
    if (!viewingStatus || !replyText.trim() || viewingStatus.userId === user.id) return;
    setSendingReply(true);
    try {
      const dmRes = await authFetch('/api/rooms/dm', {
        method: 'POST',
        body: JSON.stringify({ targetUserId: viewingStatus.userId }),
      });
      if (!dmRes.ok) {
        notify(isEn ? 'Failed to send reply.' : 'Gagal mengirim balasan.');
        return;
      }
      const meta = decodeStatusBody(viewingStatus.body);
      const snippet = meta.text ? `“${meta.text.slice(0, 60)}”` : `[Status ${viewingStatus.type}]`;
      // Notify user cleanly that DM is ready and copy message if needed
      await navigator.clipboard.writeText(`Membalas status ${snippet}: ${replyText.trim()}`).catch(() => {});
      setReplyText('');
      notify(isEn ? 'Reply copied & chat opened in Chats!' : 'Balasan disiapkan! Lanjutkan obrolan di tab Obrolan.');
    } finally {
      setSendingReply(false);
    }
  };

  const handleShareStatus = async (st: StatusUpdateDTO) => {
    const meta = decodeStatusBody(st.body);
    const shareText = meta.musicUrl
      ? `${meta.musicTitle || 'Spotify'} — ${meta.musicUrl}`
      : meta.text || `Status oleh ${st.author.displayName} di Obrol`;
    await navigator.clipboard.writeText(shareText).catch(() => {});
    notify(isEn ? 'Status copied to clipboard!' : 'Isi status disalin!');
  };

  const handleDeleteStatus = async (statusId: number) => {
    await authFetch(`/api/status/${statusId}`, { method: 'DELETE' });
    setViewingStatus(null);
    notify(isEn ? 'Status deleted.' : 'Status dihapus.');
    await loadAll(channelQuery);
  };

  const handleCreateChannel = async (e: FormEvent) => {
    e.preventDefault();
    if (newChannelName.trim().length < 2) return;
    const res = await authFetch('/api/channels', {
      method: 'POST',
      body: JSON.stringify({
        name: newChannelName.trim(),
        description: newChannelDesc.trim(),
        isPrivate: newChannelPrivate,
      }),
    });
    if (res.ok) {
      setNewChannelName('');
      setNewChannelDesc('');
      setNewChannelPrivate(false);
      setNewChannelOpen(false);
      notify(isEn ? 'Channel created!' : 'Saluran berhasil dibuat!');
      await loadAll(channelQuery);
    }
  };

  const handleToggleFollow = async (ch: ChannelSummaryDTO) => {
    const res = await authFetch(`/api/channels/${ch.id}/follow`, { method: 'POST' });
    if (res.ok) {
      const data = (await res.json()) as { isFollowing?: boolean };
      const next = Boolean(data.isFollowing);
      setChannels((prev) =>
        prev.map((item) =>
          item.id === ch.id
            ? {
                ...item,
                isFollowing: next,
                followerCount: Math.max(0, item.followerCount + (next ? 1 : -1)),
              }
            : item,
        ),
      );
      if (selectedChannel?.id === ch.id) {
        setSelectedChannel({
          ...ch,
          isFollowing: next,
          followerCount: Math.max(0, ch.followerCount + (next ? 1 : -1)),
        });
      }
      notify(next ? (isEn ? 'Following channel' : 'Mengikuti saluran') : isEn ? 'Unfollowed' : 'Berhenti mengikuti');
    }
  };

  const handleSendChannelPost = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedChannel || (!newPostBody.trim() && !newPostImage)) return;
    let payload: Record<string, unknown> = { body: newPostBody.trim() };
    if (newPostImage) {
      payload = {
        ...payload,
        mediaMime: newPostImage.type,
        base64Data: await fileToBase64(newPostImage),
      };
    }
    const res = await authFetch(`/api/channels/${selectedChannel.id}/posts`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      setNewPostBody('');
      setNewPostImage(null);
      notify(isEn ? 'Update published!' : 'Pembaruan saluran terkirim!');
      await loadChannelPosts(selectedChannel.id);
    }
  };

  const handleDeleteChannelPost = async (postId: number) => {
    if (!selectedChannel) return;
    const res = await authFetch(`/api/channel-posts/${postId}`, { method: 'DELETE' });
    if (res.ok) {
      notify(isEn ? 'Post deleted.' : 'Kiriman dihapus.');
      await loadChannelPosts(selectedChannel.id);
    }
  };

  const handleReactChannelPost = async (postId: number, emoji: string) => {
    if (!selectedChannel) return;
    await authFetch(`/api/channel-posts/${postId}/react`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    });
    await loadChannelPosts(selectedChannel.id);
  };

  const handleShareMusicToStatus = (music: { url: string; title: string }) => {
    setSubTab('status');
    setStatusType('music');
    setStatusMusicUrl(music.url);
    setStatusMusicTitle(music.title);
    setStatusText(`Lagi dengerin ${music.title} di Spotify 🎧`);
    setStatusStickers(['🎧', '✨']);
    setComposeOpen(true);
  };

  const myStatuses = statuses.filter((s) => s.userId === user.id);
  const otherStatuses = statuses.filter((s) => s.userId !== user.id);
  const visibleChannels =
    channelFilter === 'following' ? channels.filter((c) => c.isFollowing) : channels;

  return (
    <div className="relative flex h-full w-full flex-col bg-[#F2F2F7] dark:bg-[#000000] overflow-hidden">
      <header className="ios-glass sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2.5 px-4 sm:px-6 pt-3 pb-3 shrink-0">
        <div>
          <h1 className="text-[28px] sm:text-[32px] font-bold tracking-[-0.03em] text-[#000000] dark:text-white leading-none">
            {t('updates.title')}
          </h1>
          <p className="mt-1 text-[12px] text-[#8E8E93]">{t('updates.subtitle')}</p>
        </div>

        {/* 4 Segmented tabs: Status | Musik | Shorts | Saluran */}
        <div className="flex items-center gap-0.5 rounded-[10px] bg-[#767680]/12 dark:bg-[#2C2C2E] p-0.5 overflow-x-auto max-w-full">
          {(
            [
              { key: 'status', label: `${t('updates.statusTab')} (${statuses.length})` },
              { key: 'music', label: isEn ? 'Music' : 'Musik', icon: Music2, iconColor: 'text-[#1DB954]' },
              { key: 'shorts', label: t('updates.shortsTab'), icon: PlaySquare, iconColor: 'text-[#FF3B30]' },
              { key: 'channels', label: `${t('updates.channelsTab')} (${channels.length})` },
            ] as const
          ).map((tab) => {
            const active = subTab === tab.key;
            const Icon = 'icon' in tab ? tab.icon : null;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setSubTab(tab.key);
                  if (tab.key !== 'channels') setSelectedChannel(null);
                }}
                className={`h-8 inline-flex shrink-0 items-center gap-1 rounded-[8px] px-2.5 sm:px-3 text-[12.5px] font-medium transition-all cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-[#636366] text-[#000000] dark:text-white shadow-[0_1px_3px_rgba(0,0,0,0.14)]'
                    : 'text-[#6D6D72] dark:text-[#AEAEB2]'
                }`}
              >
                {Icon && <Icon className={`h-3.5 w-3.5 ${'iconColor' in tab ? tab.iconColor : ''}`} />}
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      {error && (
        <div className="mx-4 mt-3 rounded-[12px] border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/60 px-3 py-2 text-xs text-red-700 dark:text-red-300 flex justify-between items-center gap-2 shrink-0">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="underline cursor-pointer shrink-0">
            {isEn ? 'Close' : 'Tutup'}
          </button>
        </div>
      )}

      {subTab === 'music' ? (
        <SpotifyPlayer onShareToStatus={handleShareMusicToStatus} />
      ) : subTab === 'shorts' ? (
        <ShortsPlayer />
      ) : loading ? (
        <div className="flex flex-1 items-center justify-center gap-2 text-[13px] text-[#8E8E93]">
          <Loader2 className="h-4 w-4 animate-spin" /> {isEn ? 'Loading updates...' : 'Memuat pembaruan...'}
        </div>
      ) : subTab === 'status' ? (
        <div className="flex-1 overflow-y-auto chat-scrollbar px-3.5 sm:px-6 pt-4 pb-24 md:pb-10 max-w-4xl w-full mx-auto space-y-5">
          {/* Quick Creation Actions Card */}
          <section className="ios-grouped-card p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="relative shrink-0">
                  <Avatar name={user.displayName} avatarUrl={user.avatarUrl} seed={user.uid} size="lg" />
                  <span className="absolute -bottom-1 -right-1 inline-flex h-5 w-5 items-center justify-center rounded-full ios-accent-bg text-white ring-2 ring-white dark:ring-[#1C1C1E]">
                    <Plus className="h-3 w-3" />
                  </span>
                </div>
                <div>
                  <h2 className="text-[15px] font-semibold text-[#000000] dark:text-white">
                    {isEn ? 'My Status' : 'Status Saya'}
                  </h2>
                  <p className="text-[12px] text-[#8E8E93]">
                    {myStatuses.length > 0
                      ? `${myStatuses.length} ${isEn ? 'active updates · auto-expire in 24h' : 'pembaruan aktif · otomatis hilang dalam 24 jam'}`
                      : isEn
                        ? 'Share text, photo, video, voice, drawing or Spotify music'
                        : 'Bagikan teks, foto, video, suara, coretan, atau lagu Spotify'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setStatusType('text');
                  setComposeOpen(true);
                }}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full ios-accent-bg px-4 text-[13px] font-semibold text-white hover:opacity-90 cursor-pointer shrink-0"
              >
                <Plus className="h-3.5 w-3.5" /> {isEn ? 'Add Status' : 'Buat Status'}
              </button>
            </div>

            {/* Quick status type shortcuts */}
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 pt-1 border-t border-black/[0.06] dark:border-white/[0.08]">
              {(
                [
                  { type: 'text', label: isEn ? 'Text' : 'Teks', icon: PenTool, color: 'text-sky-500' },
                  { type: 'image', label: isEn ? 'Photo' : 'Foto', icon: ImagePlus, color: 'text-emerald-500' },
                  { type: 'video', label: 'Video', icon: Video, color: 'text-rose-500' },
                  { type: 'voice', label: isEn ? 'Voice' : 'Suara', icon: Mic, color: 'text-amber-500' },
                  { type: 'music', label: isEn ? 'Music' : 'Musik', icon: Music2, color: 'text-[#1DB954]' },
                  { type: 'draw', label: isEn ? 'Draw' : 'Gambar', icon: Eraser, color: 'text-violet-500' },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.type}
                    type="button"
                    onClick={() => {
                      setStatusType(item.type);
                      setComposeOpen(true);
                    }}
                    className="flex flex-col items-center gap-1 rounded-[11px] py-2 bg-black/[0.03] dark:bg-white/[0.05] hover:bg-black/[0.06] dark:hover:bg-white/[0.09] text-[11px] font-semibold text-black dark:text-white cursor-pointer"
                  >
                    <Icon className={`h-4 w-4 ${item.color}`} />
                    {item.label}
                  </button>
                );
              })}
            </div>
          </section>

          {/* My active statuses */}
          {myStatuses.length > 0 && (
            <section className="space-y-2.5">
              <h3 className="px-1 text-[12px] font-semibold text-[#6D6D72] dark:text-[#8E8E93] uppercase tracking-[0.04em]">
                {isEn ? 'Your Statuses' : 'Status Anda'}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {myStatuses.map((st) => {
                  const meta = decodeStatusBody(st.body);
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => void handleOpenStatus(st)}
                      style={{
                        backgroundColor:
                          st.type === 'music' ? '#121212' : st.type === 'text' ? st.bgColor : '#0f172a',
                      }}
                      className="rounded-[18px] p-4 h-36 flex flex-col justify-between text-left text-white shadow-sm hover:opacity-95 transition-opacity cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p className={`text-sm line-clamp-3 ${getStatusFontClass(meta.font)}`}>
                          {meta.text ||
                            (st.type === 'voice'
                              ? '🎙️ Status Suara'
                              : st.type === 'video'
                                ? '🎬 Status Video'
                                : st.type === 'music'
                                  ? `🎧 ${meta.musicTitle || 'Spotify'}`
                                  : 'Status Foto')}
                        </p>
                        {st.type === 'music' && <Music2 className="h-4 w-4 text-[#1DB954] shrink-0" />}
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-white/80">
                        <span className="inline-flex items-center gap-1">
                          <Eye className="h-3 w-3" /> {st.viewCount} · {audienceLabel(st.audience, isEn)}
                        </span>
                        <span>{formatRemainingTime(st.expiresAt)}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Other contacts' statuses */}
          <section className="space-y-2.5">
            <h3 className="px-1 text-[12px] font-semibold text-[#6D6D72] dark:text-[#8E8E93] uppercase tracking-[0.04em]">
              {isEn ? 'Recent Updates' : 'Pembaruan Kontak'}
            </h3>
            {otherStatuses.length === 0 ? (
              <div className="ios-grouped-card p-8 text-center text-[13px] text-[#8E8E93]">
                {isEn
                  ? 'No active statuses from others in the last 24 hours.'
                  : 'Belum ada status aktif dari pengguna lain dalam 24 jam terakhir.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                {otherStatuses.map((st) => {
                  const meta = decodeStatusBody(st.body);
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => void handleOpenStatus(st)}
                      className={`ios-grouped-card p-3.5 text-left hover:scale-[1.01] transition-all cursor-pointer space-y-3 ${
                        st.viewedByMe ? '' : 'border-2 border-[var(--ios-accent)]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <Avatar
                          name={st.author.displayName}
                          avatarUrl={st.author.avatarUrl}
                          seed={st.author.uid}
                          size="sm"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[13px] font-semibold text-[#000000] dark:text-white">
                            {st.author.displayName}
                          </div>
                          <div className="text-[11px] text-[#8E8E93]">
                            {formatRemainingTime(st.expiresAt)}
                          </div>
                        </div>
                        {st.type === 'music' && <Music2 className="h-4 w-4 text-[#1DB954]" />}
                        {st.type === 'voice' && <Mic className="h-4 w-4 text-amber-500" />}
                        {st.type === 'video' && <Video className="h-4 w-4 text-rose-500" />}
                      </div>
                      <div
                        style={{
                          backgroundColor:
                            st.type === 'music' ? '#121212' : st.type === 'text' ? st.bgColor : '#0f172a',
                        }}
                        className="rounded-[12px] p-3 h-24 flex flex-col items-center justify-center text-center text-[13px] text-white line-clamp-3 shadow-inner gap-1"
                      >
                        <span className={getStatusFontClass(meta.font)}>
                          {meta.text ||
                            (st.type === 'voice'
                              ? 'Putar Status Suara'
                              : st.type === 'video'
                                ? 'Putar Video Status'
                                : st.type === 'music'
                                  ? meta.musicTitle || 'Lagu Spotify'
                                  : 'Lihat Foto')}
                        </span>
                        {meta.stickers && meta.stickers.length > 0 && (
                          <span className="text-base">{meta.stickers.slice(0, 4).join(' ')}</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Dual quick promo cards: Spotify + YouTube Shorts */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <section className="ios-grouped-card p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[#1DB954]/15 text-[#1DB954]">
                  <Music2 className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <div className="text-[14px] font-semibold text-black dark:text-white truncate">
                    {isEn ? 'Spotify Music Hub' : 'Dengarkan Spotify'}
                  </div>
                  <div className="text-[11.5px] text-[#8E8E93] truncate">
                    {isEn ? 'Connect account or play any playlist' : 'Putar lagu favorit & bagikan ke status'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSubTab('music')}
                className="h-8 rounded-full bg-[#1DB954] px-3.5 text-[12px] font-semibold text-white shrink-0 cursor-pointer"
              >
                {isEn ? 'Listen' : 'Putar'}
              </button>
            </section>

            <section className="ios-grouped-card p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-[#FF3B30]/12 text-[#FF3B30]">
                  <PlaySquare className="h-5 w-5" />
                </span>
                <div className="min-w-0">
                  <div className="text-[14px] font-semibold text-black dark:text-white truncate">
                    YouTube Shorts
                  </div>
                  <div className="text-[11.5px] text-[#8E8E93] truncate">
                    {isEn ? 'Watch vertical videos right here' : 'Tonton video vertikal tanpa keluar aplikasi'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSubTab('shorts')}
                className="h-8 rounded-full ios-accent-bg px-3.5 text-[12px] font-semibold text-white shrink-0 cursor-pointer"
              >
                {isEn ? 'Watch' : 'Tonton'}
              </button>
            </section>
          </div>
        </div>
      ) : (
        /* Channels Tab */
        <div className="flex flex-1 min-h-0 overflow-hidden">
          <div
            className={`${
              selectedChannel ? 'hidden md:flex' : 'flex'
            } w-full md:w-80 flex-col border-r border-black/[0.08] dark:border-white/[0.1] bg-white dark:bg-[#1C1C1E]`}
          >
            <div className="p-3 border-b border-black/[0.06] dark:border-white/[0.08] space-y-2">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="h-3.5 w-3.5 text-[#8E8E93] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={channelQuery}
                    onChange={(e) => {
                      setChannelQuery(e.target.value);
                      void loadAll(e.target.value);
                    }}
                    placeholder={isEn ? 'Search channels...' : 'Cari saluran...'}
                    className="w-full h-9 rounded-[10px] bg-[#767680]/12 dark:bg-[#2C2C2E] pl-8 pr-3 text-[13px] text-[#000000] dark:text-white placeholder:text-[#8E8E93] focus:outline-none focus:ring-2 ios-accent-ring"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setNewChannelOpen(true)}
                  title={isEn ? 'Create channel' : 'Buat saluran baru'}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full ios-accent-bg text-white hover:opacity-90 cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
              <div className="flex gap-1.5">
                {(['all', 'following'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setChannelFilter(k)}
                    className={`rounded-full px-3 py-1 text-[11.5px] font-semibold cursor-pointer ${
                      channelFilter === k
                        ? 'ios-accent-bg text-white'
                        : 'bg-[#767680]/10 dark:bg-[#2C2C2E] text-[#6D6D72] dark:text-[#AEAEB2]'
                    }`}
                  >
                    {k === 'all' ? (isEn ? 'Discover' : 'Jelajahi') : isEn ? 'Following' : 'Mengikuti'}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto chat-scrollbar p-2 pb-24 md:pb-4 space-y-1">
              {visibleChannels.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#8E8E93]">
                  {isEn ? 'No channels found.' : 'Belum ada saluran ditemukan.'}
                </div>
              ) : (
                visibleChannels.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => handleSelectChannel(ch)}
                    className={`w-full flex items-start gap-3 rounded-[12px] px-3 py-2.5 text-left transition-colors cursor-pointer ${
                      selectedChannel?.id === ch.id
                        ? 'ios-accent-soft'
                        : 'hover:bg-black/[0.03] dark:hover:bg-white/[0.05]'
                    }`}
                  >
                    <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] ios-accent-soft ios-accent-text">
                      {ch.isPrivate ? <Lock className="h-4 w-4" /> : <Megaphone className="h-4.5 w-4.5" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[14px] font-semibold text-[#000000] dark:text-white">
                          {ch.name}
                        </span>
                        <span className="text-[11px] text-[#8E8E93] tabular-nums shrink-0">
                          {ch.followerCount}
                        </span>
                      </div>
                      <p className="truncate text-[12px] text-[#8E8E93] mt-0.5">
                        {ch.lastPost?.body || ch.description}
                      </p>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>

          <div
            className={`${
              selectedChannel ? 'flex' : 'hidden md:flex'
            } flex-1 flex-col min-w-0 bg-[#F2F2F7] dark:bg-[#000000]`}
          >
            {selectedChannel ? (
              <>
                <div className="flex items-center justify-between gap-2 border-b border-black/[0.08] dark:border-white/[0.1] bg-white/90 dark:bg-[#1C1C1E]/90 backdrop-blur-md px-4 py-3 shrink-0">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedChannel(null)}
                        className="md:hidden text-[13px] font-medium ios-accent-text cursor-pointer"
                      >
                        ←
                      </button>
                      <h2 className="truncate text-[15px] font-semibold text-[#000000] dark:text-white flex items-center gap-1.5">
                        {selectedChannel.name}
                        {selectedChannel.isPrivate ? (
                          <Lock className="h-3.5 w-3.5 text-[#8E8E93]" />
                        ) : (
                          <Globe className="h-3.5 w-3.5 ios-accent-text" />
                        )}
                      </h2>
                    </div>
                    <p className="text-[11px] text-[#8E8E93] truncate">
                      <Users className="inline h-3 w-3 mr-1" />
                      {selectedChannel.followerCount} {isEn ? 'followers' : 'pengikut'} ·{' '}
                      {selectedChannel.description}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard
                          .writeText(`${window.location.origin}/?channel=${selectedChannel.slug}`)
                          .catch(() => {});
                        notify(isEn ? 'Channel link copied!' : 'Tautan saluran disalin!');
                      }}
                      title={isEn ? 'Share channel' : 'Bagikan saluran'}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#767680]/12 dark:bg-[#2C2C2E] text-black dark:text-white cursor-pointer"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleFollow(selectedChannel)}
                      className={`h-8 rounded-full px-3.5 text-[12px] font-semibold transition-colors cursor-pointer ${
                        selectedChannel.isFollowing
                          ? 'bg-[#767680]/12 dark:bg-[#2C2C2E] text-[#000000] dark:text-white'
                          : 'ios-accent-bg text-white hover:opacity-90'
                      }`}
                    >
                      {selectedChannel.isFollowing ? (
                        <span className="inline-flex items-center gap-1">
                          <Check className="h-3.5 w-3.5" /> {isEn ? 'Following' : 'Mengikuti'}
                        </span>
                      ) : isEn ? (
                        'Follow'
                      ) : (
                        'Ikuti'
                      )}
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto chat-scrollbar p-4 sm:p-6 pb-24 md:pb-6 space-y-3 max-w-3xl w-full mx-auto">
                  {channelPosts.length === 0 ? (
                    <div className="ios-grouped-card p-8 text-center text-[13px] text-[#8E8E93]">
                      {isEn ? 'No updates in this channel yet.' : 'Belum ada pembaruan di saluran ini.'}
                    </div>
                  ) : (
                    channelPosts.map((post) => (
                      <article key={post.id} className="ios-grouped-card p-4 space-y-2.5">
                        <div className="flex items-center justify-between text-[11px] text-[#8E8E93]">
                          <span className="font-semibold text-[#000000] dark:text-white">
                            {post.authorName}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="font-mono tabular-nums">
                              {formatMessageTime(post.createdAt)}
                            </span>
                            {selectedChannel.createdById === user.id && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteChannelPost(post.id)}
                                aria-label="Hapus kiriman"
                                className="text-red-500/80 hover:text-red-600 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                        {post.hasMedia && <ChannelPostImage postId={post.id} />}
                        {post.body && (
                          <p className="text-[14px] text-[#000000] dark:text-white/95 whitespace-pre-wrap leading-relaxed">
                            {post.body}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          {CHANNEL_REACT_EMOJIS.map((em) => {
                            const found = post.reactions.find((r) => r.emoji === em);
                            return (
                              <button
                                key={em}
                                type="button"
                                onClick={() => void handleReactChannelPost(post.id, em)}
                                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[12px] cursor-pointer transition-colors ${
                                  found?.reactedByMe
                                    ? 'ios-accent-soft ios-accent-text font-semibold'
                                    : 'bg-[#767680]/10 dark:bg-[#2C2C2E] text-[#6D6D72] dark:text-[#AEAEB2]'
                                }`}
                              >
                                {em} {found ? found.count : ''}
                              </button>
                            );
                          })}
                        </div>
                      </article>
                    ))
                  )}
                </div>

                {selectedChannel.createdById === user.id && (
                  <form
                    onSubmit={(e) => void handleSendChannelPost(e)}
                    className="border-t border-black/[0.08] dark:border-white/[0.1] bg-white/90 dark:bg-[#1C1C1E]/90 backdrop-blur-md p-3 space-y-2"
                  >
                    {newPostImage && (
                      <div className="flex items-center justify-between rounded-[10px] ios-accent-soft px-3 py-1.5 text-xs">
                        <span className="truncate font-medium">{newPostImage.name}</span>
                        <button
                          type="button"
                          onClick={() => setNewPostImage(null)}
                          className="cursor-pointer ml-2"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                    <div className="flex items-center gap-2">
                      <input
                        ref={postImageRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f && isImageMime(f.type) && f.size <= MAX_ATTACHMENT_BYTES) {
                            setNewPostImage(f);
                          }
                        }}
                      />
                      <button
                        type="button"
                        onClick={() => postImageRef.current?.click()}
                        title={isEn ? 'Attach image' : 'Lampirkan gambar'}
                        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#767680]/12 dark:bg-[#2C2C2E] text-black dark:text-white cursor-pointer"
                      >
                        <ImagePlus className="h-4 w-4" />
                      </button>
                      <input
                        value={newPostBody}
                        onChange={(e) => setNewPostBody(e.target.value)}
                        placeholder={
                          isEn
                            ? 'Publish an update to all followers...'
                            : 'Kirim pembaruan ke semua pengikut saluran...'
                        }
                        className="flex-1 h-10 rounded-full bg-[#767680]/12 dark:bg-[#2C2C2E] px-4 text-[14px] text-[#000000] dark:text-white placeholder:text-[#8E8E93] focus:outline-none focus:ring-2 ios-accent-ring"
                      />
                      <button
                        type="submit"
                        disabled={!newPostBody.trim() && !newPostImage}
                        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full ios-accent-bg text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
                      >
                        <SendHorizontal className="h-4 w-4" />
                      </button>
                    </div>
                  </form>
                )}
              </>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center p-8 text-center text-[#8E8E93]">
                <Megaphone className="h-8 w-8 mb-2 opacity-40" />
                <p className="text-sm font-medium text-black dark:text-white">
                  {isEn ? 'Select a channel' : 'Pilih saluran'}
                </p>
                <p className="text-xs mt-1">
                  {isEn
                    ? 'Follow public channels or create your own broadcast.'
                    : 'Ikuti saluran publik/privat atau buat saluran Anda sendiri.'}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Toast pill */}
      {toast && (
        <div className="pointer-events-none fixed bottom-20 md:bottom-6 left-1/2 -translate-x-1/2 z-50 inline-flex items-center gap-1.5 rounded-full ios-accent-bg px-4 py-2 text-xs font-semibold text-white shadow-lg whitespace-nowrap">
          <Check className="h-3.5 w-3.5" />
          {toast}
        </div>
      )}

      {/* Create Status Modal (Text / Image / Video / Voice / Music / Draw + Stickers + Fonts + Audience) */}
      {composeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-3 sm:p-4">
          <form
            onSubmit={(e) => void handleCreateStatus(e)}
            className="w-full max-w-lg max-h-[92dvh] overflow-y-auto ios-grouped-card p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-black dark:text-white">
                {isEn ? 'Create Status Update' : 'Buat Status Baru'}
              </h2>
              <button
                type="button"
                onClick={resetComposer}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/[0.06] dark:bg-white/[0.1] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Type switcher */}
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 rounded-[11px] bg-[#E5E5EA]/70 dark:bg-[#2C2C2E] p-1">
              {(
                [
                  { k: 'text', l: isEn ? 'Text' : 'Teks' },
                  { k: 'image', l: isEn ? 'Photo' : 'Foto' },
                  { k: 'video', l: 'Video' },
                  { k: 'voice', l: isEn ? 'Voice' : 'Suara' },
                  { k: 'music', l: isEn ? 'Music' : 'Musik' },
                  { k: 'draw', l: isEn ? 'Draw' : 'Coret' },
                ] as const
              ).map((item) => (
                <button
                  key={item.k}
                  type="button"
                  onClick={() => {
                    setStatusType(item.k);
                    setError(null);
                  }}
                  className={`h-8 rounded-[8px] text-[11.5px] font-semibold cursor-pointer ${
                    statusType === item.k
                      ? 'bg-white dark:bg-[#636366] text-black dark:text-white shadow-xs'
                      : 'text-[#6D6D72] dark:text-[#AEAEB2]'
                  }`}
                >
                  {item.l}
                </button>
              ))}
            </div>

            {/* Body based on selected type */}
            {statusType === 'text' && (
              <div className="space-y-3">
                <div style={{ backgroundColor: statusColor }} className="rounded-[18px] p-4 space-y-2">
                  <textarea
                    rows={4}
                    required
                    maxLength={400}
                    value={statusText}
                    onChange={(e) => setStatusText(e.target.value)}
                    placeholder={isEn ? 'Share your story today...' : 'Bagikan cerita atau kabar hari ini...'}
                    className={`w-full bg-transparent text-center text-lg text-white placeholder:text-white/70 focus:outline-none resize-none ${getStatusFontClass(statusFont)}`}
                  />
                  {statusStickers.length > 0 && (
                    <div className="flex justify-center gap-1.5 text-2xl">
                      {statusStickers.map((s) => (
                        <span key={s}>{s}</span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Color dots */}
                <div className="flex items-center justify-center gap-2">
                  {STATUS_BG_COLORS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setStatusColor(c)}
                      style={{ backgroundColor: c }}
                      className={`h-6 w-6 rounded-full cursor-pointer transition-transform ${
                        statusColor === c ? 'ring-2 ring-offset-2 ring-[var(--ios-accent)] scale-110' : ''
                      }`}
                    />
                  ))}
                </div>

                {/* Font selector */}
                <div className="flex items-center justify-center gap-1.5">
                  {FONT_OPTIONS.map((f) => (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => setStatusFont(f.key)}
                      className={`rounded-full px-3 py-1 text-[11.5px] font-semibold cursor-pointer ${
                        statusFont === f.key
                          ? 'ios-accent-bg text-white'
                          : 'bg-black/[0.06] dark:bg-white/[0.1] text-[#6D6D72] dark:text-[#AEAEB2]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {statusType === 'image' && (
              <div className="space-y-2.5">
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f && isImageMime(f.type) && f.size <= MAX_ATTACHMENT_BYTES) {
                      setStatusMediaFile(f);
                    } else if (f) {
                      setError(isEn ? 'Use PNG/JPG/WebP/GIF max 2.5 MB.' : 'Gunakan PNG/JPG/WebP/GIF maksimal 2,5 MB.');
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  className="w-full h-32 rounded-[16px] border-2 border-dashed border-black/15 dark:border-white/20 flex flex-col items-center justify-center gap-1 text-xs text-[#8E8E93] cursor-pointer"
                >
                  <ImagePlus className="h-6 w-6 ios-accent-text" />
                  <span>{statusMediaFile ? statusMediaFile.name : isEn ? 'Choose photo (max 2.5 MB)' : 'Pilih foto (maks. 2,5 MB)'}</span>
                </button>
                <input
                  value={statusText}
                  onChange={(e) => setStatusText(e.target.value)}
                  placeholder={isEn ? 'Add caption (optional)...' : 'Tambah keterangan foto (opsional)...'}
                  className="w-full h-10 rounded-[12px] bg-[#E5E5EA]/70 dark:bg-[#2C2C2E] px-3 text-sm text-black dark:text-white outline-none"
                />
              </div>
            )}

            {statusType === 'video' && (
              <div className="space-y-2.5">
                <input
                  ref={videoInputRef}
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f && f.size <= 3_500_000) {
                      setStatusMediaFile(f);
                    } else if (f) {
                      setError(isEn ? 'Max video size is 3.5 MB.' : 'Ukuran video maksimal 3,5 MB.');
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={() => videoInputRef.current?.click()}
                  className="w-full h-32 rounded-[16px] border-2 border-dashed border-black/15 dark:border-white/20 flex flex-col items-center justify-center gap-1 text-xs text-[#8E8E93] cursor-pointer"
                >
                  <Video className="h-6 w-6 text-rose-500" />
                  <span>
                    {statusMediaFile
                      ? statusMediaFile.name
                      : isEn
                        ? 'Choose short video MP4/WebM (max 3.5 MB)'
                        : 'Pilih video pendek MP4/WebM (maks. 3,5 MB)'}
                  </span>
                </button>
                <input
                  value={statusText}
                  onChange={(e) => setStatusText(e.target.value)}
                  placeholder={isEn ? 'Add caption (optional)...' : 'Tambah keterangan video (opsional)...'}
                  className="w-full h-10 rounded-[12px] bg-[#E5E5EA]/70 dark:bg-[#2C2C2E] px-3 text-sm text-black dark:text-white outline-none"
                />
              </div>
            )}

            {statusType === 'voice' && (
              <div className="space-y-3 text-center">
                <div className="rounded-[18px] bg-gradient-to-br from-amber-500 to-orange-600 p-5 text-white space-y-3">
                  <div className="text-sm font-semibold">
                    {recordingVoice
                      ? `${isEn ? 'Recording...' : 'Merekam...'} ${voiceSeconds}d`
                      : voiceBlob
                        ? isEn
                          ? 'Voice ready to post!'
                          : 'Rekaman siap dibagikan!'
                        : isEn
                          ? 'Tap mic to record voice status'
                          : 'Tekan mikrofon untuk merekam status suara'}
                  </div>
                  <button
                    type="button"
                    onClick={recordingVoice ? stopVoiceRecording : () => void startVoiceRecording()}
                    className={`mx-auto inline-flex h-14 w-14 items-center justify-center rounded-full shadow-lg cursor-pointer transition-transform active:scale-95 ${
                      recordingVoice ? 'bg-white text-red-600' : 'bg-white/25 text-white'
                    }`}
                  >
                    {recordingVoice ? <Square className="h-5 w-5 fill-current" /> : <Mic className="h-6 w-6" />}
                  </button>
                </div>
                <input
                  value={statusText}
                  onChange={(e) => setStatusText(e.target.value)}
                  placeholder={isEn ? 'Short caption (optional)...' : 'Judul singkat (opsional)...'}
                  className="w-full h-10 rounded-[12px] bg-[#E5E5EA]/70 dark:bg-[#2C2C2E] px-3 text-sm text-black dark:text-white outline-none"
                />
              </div>
            )}

            {statusType === 'music' && (
              <div className="space-y-3">
                <div className="rounded-[14px] bg-[#121212] p-3.5 text-white space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#1DB954]">
                    <Music2 className="h-4 w-4" /> Spotify Music Status
                  </div>
                  <input
                    value={statusMusicTitle}
                    onChange={(e) => setStatusMusicTitle(e.target.value)}
                    placeholder={isEn ? 'Song / playlist title' : 'Judul lagu / playlist'}
                    className="w-full h-9 rounded-[10px] bg-white/10 px-3 text-xs text-white placeholder:text-white/50 outline-none"
                  />
                  <input
                    value={statusMusicUrl}
                    onChange={(e) => setStatusMusicUrl(e.target.value)}
                    placeholder="https://open.spotify.com/track/..."
                    className="w-full h-9 rounded-[10px] bg-white/10 px-3 text-xs text-white font-mono placeholder:text-white/50 outline-none"
                  />
                  <div className="flex flex-wrap gap-1">
                    {SPOTIFY_CURATED_PRESETS.slice(0, 4).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setStatusMusicTitle(p.title);
                          setStatusMusicUrl(p.url);
                        }}
                        className="rounded-full bg-[#1DB954]/20 px-2.5 py-0.5 text-[10.5px] font-semibold text-[#4ade80] cursor-pointer"
                      >
                        {p.title}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  value={statusText}
                  onChange={(e) => setStatusText(e.target.value)}
                  placeholder={isEn ? 'Share your vibe...' : 'Tulis caption musik Anda...'}
                  className="w-full h-10 rounded-[12px] bg-[#E5E5EA]/70 dark:bg-[#2C2C2E] px-3 text-sm text-black dark:text-white outline-none"
                />
              </div>
            )}

            {statusType === 'draw' && (
              <div className="space-y-2.5">
                <canvas
                  ref={canvasRef}
                  width={420}
                  height={280}
                  onPointerDown={handleCanvasDown}
                  onPointerMove={handleCanvasMove}
                  onPointerUp={handleCanvasUp}
                  onPointerLeave={handleCanvasUp}
                  className="w-full h-52 rounded-[16px] touch-none cursor-crosshair border border-black/10"
                />
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {DRAW_COLORS.map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setDrawColor(c)}
                        style={{ backgroundColor: c }}
                        className={`h-6 w-6 rounded-full border border-black/20 cursor-pointer ${
                          drawColor === c ? 'ring-2 ring-offset-1 ring-[var(--ios-accent)]' : ''
                        }`}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => initCanvasBackground(statusColor)}
                    className="inline-flex h-7 items-center gap-1 rounded-full bg-black/[0.06] dark:bg-white/[0.1] px-2.5 text-[11px] font-semibold cursor-pointer"
                  >
                    <Eraser className="h-3 w-3" /> {isEn ? 'Clear' : 'Bersihkan'}
                  </button>
                </div>
                <input
                  value={statusText}
                  onChange={(e) => setStatusText(e.target.value)}
                  placeholder={isEn ? 'Caption (optional)...' : 'Keterangan coretan (opsional)...'}
                  className="w-full h-9 rounded-[11px] bg-[#E5E5EA]/70 dark:bg-[#2C2C2E] px-3 text-xs text-black dark:text-white outline-none"
                />
              </div>
            )}

            {/* Emoji Stickers bar */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#8E8E93]">
                {isEn ? 'Emoji Stickers' : 'Stiker Emoji'}
              </div>
              <div className="flex flex-wrap gap-1">
                {STICKER_PALETTE.map((em) => {
                  const selected = statusStickers.includes(em);
                  return (
                    <button
                      key={em}
                      type="button"
                      onClick={() => toggleSticker(em)}
                      className={`h-8 w-8 rounded-full text-base cursor-pointer transition-transform ${
                        selected ? 'ios-accent-soft ring-2 ring-[var(--ios-accent)] scale-105' : 'bg-black/[0.04] dark:bg-white/[0.06]'
                      }`}
                    >
                      {em}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Audience / Privacy selector */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#8E8E93]">
                {isEn ? 'Audience Privacy' : 'Privasi Pemirsa'}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {AUDIENCE_OPTIONS.map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setStatusAudience(opt.key)}
                    className={`h-8 rounded-[10px] text-[11.5px] font-semibold cursor-pointer ${
                      statusAudience === opt.key
                        ? 'ios-accent-bg text-white'
                        : 'bg-[#E5E5EA]/70 dark:bg-[#2C2C2E] text-[#6D6D72] dark:text-[#AEAEB2]'
                    }`}
                  >
                    {isEn ? opt.labelEn : opt.labelId}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={resetComposer}
                className="h-10 rounded-[12px] bg-black/[0.06] dark:bg-white/[0.1] px-4 text-xs font-semibold text-black dark:text-white cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Batal'}
              </button>
              <button
                type="submit"
                disabled={postingStatus}
                className="h-10 rounded-[12px] ios-accent-bg px-5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50 cursor-pointer"
              >
                {postingStatus ? (isEn ? 'Posting...' : 'Mengunggah...') : isEn ? 'Share Status' : 'Bagikan Status'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Status Viewer */}
      {viewingStatus && (() => {
        const meta = decodeStatusBody(viewingStatus.body);
        const spotifyParsed = meta.musicUrl ? parseSpotifyUrl(meta.musicUrl) : null;
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-md p-3 sm:p-4"
            onClick={() => setViewingStatus(null)}
          >
            <div
              style={{
                backgroundColor:
                  viewingStatus.type === 'music'
                    ? '#121212'
                    : viewingStatus.type === 'text'
                      ? viewingStatus.bgColor
                      : '#0f172a',
              }}
              className="w-full max-w-md max-h-[92dvh] overflow-y-auto rounded-[24px] p-5 text-white shadow-2xl space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Progress bar */}
              <div className="h-1 w-full rounded-full bg-white/25 overflow-hidden">
                <div className="h-full w-full bg-white rounded-full" />
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Avatar
                    name={viewingStatus.author.displayName}
                    avatarUrl={viewingStatus.author.avatarUrl}
                    seed={viewingStatus.author.uid}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">
                      {viewingStatus.author.displayName}
                    </div>
                    <div className="text-[10.5px] text-white/75">
                      {formatRemainingTime(viewingStatus.expiresAt)} ·{' '}
                      {audienceLabel(viewingStatus.audience, isEn)}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleShareStatus(viewingStatus)}
                    aria-label="Bagikan status"
                    className="rounded-full p-1.5 text-white/80 hover:bg-white/15 cursor-pointer"
                  >
                    <Share2 className="h-4 w-4" />
                  </button>
                  {viewingStatus.userId === user.id && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteStatus(viewingStatus.id)}
                      aria-label="Hapus status"
                      className="rounded-full p-1.5 text-white/80 hover:bg-white/15 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setViewingStatus(null)}
                    aria-label="Tutup status"
                    className="rounded-full p-1.5 text-white/80 hover:bg-white/15 cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {viewingStatus.hasMedia && (
                <StatusMediaContent
                  statusId={viewingStatus.id}
                  type={viewingStatus.type}
                  alt={meta.text || 'Media status'}
                />
              )}

              {spotifyParsed && (
                <div className="rounded-[14px] overflow-hidden border border-white/10">
                  <iframe
                    src={spotifyParsed.embedUrl}
                    title={meta.musicTitle || 'Spotify Status'}
                    width="100%"
                    height="152"
                    allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
                    loading="lazy"
                    className="w-full border-0 block"
                  />
                </div>
              )}

              {meta.text && (
                <p
                  className={`text-center text-lg leading-relaxed whitespace-pre-wrap py-3 ${getStatusFontClass(
                    meta.font,
                  )}`}
                >
                  {meta.text}
                </p>
              )}

              {meta.stickers && meta.stickers.length > 0 && (
                <div className="flex justify-center gap-2 text-2xl pb-1">
                  {meta.stickers.map((s) => (
                    <span key={s}>{s}</span>
                  ))}
                </div>
              )}

              {/* Footer: Viewers (for owner) OR React + Reply (for others) */}
              <div className="border-t border-white/20 pt-3 space-y-3">
                {viewingStatus.userId === user.id ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowViewersList((v) => !v)}
                      className="w-full flex items-center justify-between text-xs text-white/90 cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1.5 font-semibold">
                        <Eye className="h-3.5 w-3.5" />
                        {isEn
                          ? `Viewed by ${viewingStatus.viewCount}`
                          : `Dilihat oleh ${viewingStatus.viewCount} orang`}
                      </span>
                      <span className="text-[11px] opacity-75">
                        {showViewersList ? '▲' : '▼'}
                      </span>
                    </button>
                    {showViewersList && (
                      <div className="space-y-1.5 max-h-36 overflow-y-auto pt-1">
                        {viewingStatus.viewers && viewingStatus.viewers.length > 0 ? (
                          viewingStatus.viewers.map((v) => (
                            <div
                              key={v.id}
                              className="flex items-center justify-between rounded-[10px] bg-white/10 px-3 py-1.5 text-xs"
                            >
                              <span className="font-medium">{v.displayName}</span>
                              <span className="text-[10.5px] text-white/70">
                                {formatMessageTime(v.viewedAt)}
                              </span>
                            </div>
                          ))
                        ) : (
                          <div className="text-xs text-white/60 text-center py-2">
                            {isEn ? 'No viewers yet.' : 'Belum ada yang melihat.'}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-center gap-1.5">
                      {STATUS_REACT_EMOJIS.map((em) => (
                        <button
                          key={em}
                          type="button"
                          onClick={() => void handleReactStatus(viewingStatus.id, em)}
                          className={`h-9 w-9 rounded-full text-base transition-transform hover:scale-110 cursor-pointer ${
                            viewingStatus.myReaction === em ? 'bg-white/30 scale-105' : 'bg-white/12'
                          }`}
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                    <form onSubmit={handleReplyStatus} className="flex items-center gap-2">
                      <input
                        value={replyText}
                        onChange={(e) => setReplyText(e.target.value)}
                        placeholder={isEn ? 'Reply to status...' : 'Balas status ini...'}
                        className="flex-1 h-9 rounded-full bg-white/15 px-3.5 text-xs text-white placeholder:text-white/65 outline-none"
                      />
                      <button
                        type="submit"
                        disabled={sendingReply || !replyText.trim()}
                        className="inline-flex h-9 w-9 items-center justify-center rounded-full ios-accent-bg text-white cursor-pointer disabled:opacity-50"
                      >
                        <SendHorizontal className="h-3.5 w-3.5" />
                      </button>
                    </form>
                  </>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* Create Channel Modal */}
      {newChannelOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4">
          <form
            onSubmit={(e) => void handleCreateChannel(e)}
            className="w-full max-w-sm ios-grouped-card p-5 shadow-2xl space-y-3.5"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-black dark:text-white">
                {isEn ? 'Create New Channel' : 'Buat Saluran Baru'}
              </h2>
              <button
                type="button"
                onClick={() => setNewChannelOpen(false)}
                className="rounded-full p-1 text-[#8E8E93] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <input
              required
              value={newChannelName}
              onChange={(e) => setNewChannelName(e.target.value)}
              placeholder={isEn ? 'Channel name' : 'Nama saluran'}
              className="w-full h-10 rounded-[12px] bg-[#E5E5EA]/70 dark:bg-[#2C2C2E] px-3 text-sm text-black dark:text-white outline-none"
            />
            <textarea
              rows={2}
              value={newChannelDesc}
              onChange={(e) => setNewChannelDesc(e.target.value)}
              placeholder={isEn ? 'Short description...' : 'Deskripsi singkat saluran...'}
              className="w-full rounded-[12px] bg-[#E5E5EA]/70 dark:bg-[#2C2C2E] px-3 py-2 text-sm text-black dark:text-white outline-none resize-none"
            />
            <label className="flex items-center justify-between rounded-[12px] bg-[#E5E5EA]/50 dark:bg-[#2C2C2E] px-3 py-2.5 text-xs font-semibold text-black dark:text-white cursor-pointer">
              <span className="inline-flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5" />
                {isEn ? 'Private Channel' : 'Saluran Privat'}
              </span>
              <input
                type="checkbox"
                checked={newChannelPrivate}
                onChange={(e) => setNewChannelPrivate(e.target.checked)}
                className="h-4 w-4 accent-[#007AFF]"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewChannelOpen(false)}
                className="h-9 rounded-[11px] bg-black/[0.06] dark:bg-white/[0.1] px-3 text-xs font-semibold text-black dark:text-white cursor-pointer"
              >
                {isEn ? 'Cancel' : 'Batal'}
              </button>
              <button
                type="submit"
                className="h-9 rounded-[11px] ios-accent-bg px-4 text-xs font-semibold text-white cursor-pointer"
              >
                {isEn ? 'Create' : 'Buat'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
