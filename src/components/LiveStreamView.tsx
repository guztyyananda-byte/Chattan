import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Camera,
  CameraOff,
  Check,
  Coins,
  Copy,
  Eye,
  Flag,
  Flame,
  Gift,
  Heart,
  KeyRound,
  Loader2,
  Mic,
  MicOff,
  MonitorUp,
  Pin,
  Radio,
  RefreshCw,
  Search,
  SendHorizontal,
  Share2,
  Shield,
  Square,
  Swords,
  Trash2,
  Trophy,
  UserCheck,
  UserPlus,
  Users,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import { authFetch } from '../lib/firebase';
import { useLanguage } from '../contexts/LanguageContext';
import type { UserProfile } from '../types/chat';
import { Avatar } from './Avatar';
import { AgoraLiveBroadcast } from './AgoraLiveBroadcast';
import {
  computeBattleSplit,
  formatCompactNumber,
  formatCountdownSec,
  type FeatureStatus,
  type LiveCapabilityItem,
} from '../utils/liveLogic';

interface LiveCategory {
  id: number;
  slug: string;
  name: string;
  icon: string;
}

interface LiveGift {
  id: number;
  code: string;
  name: string;
  emoji: string;
  coinPrice: number;
  animationTier: string;
}

interface AdapterStatus {
  provider: string;
  configured: boolean;
  rtmpIngestUrl: string | null;
  hlsBaseUrl: string | null;
  missingEnvVars: string[];
  paymentAdapter: {
    provider: string;
    configured: boolean;
    missingEnvVars: string[];
  };
  commissionPct: number;
  capabilities: LiveCapabilityItem[];
}

interface LiveStreamItem {
  id: number;
  hostId: number;
  host: {
    id: number;
    uid: string;
    displayName: string;
    username: string | null;
    avatarUrl: string | null;
    isVerified: boolean;
  };
  followerCount?: number;
  categoryId: number | null;
  categoryName: string | null;
  title: string;
  description: string;
  visibility: string;
  status: 'scheduled' | 'live' | 'ended';
  ingestProvider: string;
  playbackUrl: string | null;
  streamKeyPrefix?: string | null;
  isRecording: boolean;
  slowModeSec: number;
  followersOnlyChat: boolean;
  peakViewers: number;
  totalLikes: number;
  totalGiftCoins: number;
  viewerCount: number;
  isFollowingHost: boolean;
  canModerate?: boolean;
  isHost?: boolean;
  scheduledAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
}

interface LiveChatMsg {
  id: number;
  streamId: number;
  userId: number;
  body: string;
  msgType: string;
  giftCode: string | null;
  giftCoins: number | null;
  isPinned: boolean;
  createdAt: string;
  senderName: string;
  senderAvatar: string | null;
  senderVerified: boolean;
}

interface LiveBattle {
  id: number;
  streamId: number;
  hostId: number;
  challengerId: number | null;
  challengerName?: string;
  status: string;
  hostScore: number;
  challengerScore: number;
  durationSec: number;
  winnerId: number | null;
  startedAt: string;
}

interface WalletTx {
  id: number;
  txId: string;
  txType: string;
  coinDelta: number;
  diamondDelta: number;
  status: string;
  note: string;
  createdAt: string;
}

interface CreatorStats {
  totalSessions: number;
  liveNow: number;
  totalLikes: number;
  totalGiftCoins: number;
  peakViewers: number;
  followers: number;
  creatorDiamonds: number;
  coinBalance: number;
}

interface LiveStreamViewProps {
  user: UserProfile;
  onSendWs?: (payload: Record<string, unknown>) => void;
}

type LiveSubTab = 'agora' | 'discover' | 'studio' | 'wallet' | 'rankings' | 'creator' | 'status';

function statusBadgeStyle(status: FeatureStatus): string {
  if (status === 'completed') return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300';
  if (status === 'partial') return 'bg-sky-500/15 text-sky-700 dark:text-sky-300';
  if (status === 'requires_credentials') return 'bg-amber-500/15 text-amber-700 dark:text-amber-300';
  return 'bg-slate-500/15 text-slate-600 dark:text-slate-300';
}

function statusBadgeLabel(status: FeatureStatus, isEn: boolean): string {
  if (status === 'completed') return isEn ? 'Completed' : 'Selesai';
  if (status === 'partial') return isEn ? 'Partial' : 'Sebagian';
  if (status === 'requires_credentials') return isEn ? 'Needs Config' : 'Perlu Konfigurasi';
  return isEn ? 'Planned' : 'Direncanakan';
}

export function LiveStreamView({ user, onSendWs }: LiveStreamViewProps) {
  const { language } = useLanguage();
  const isEn = language === 'en';

  const [subTab, setSubTab] = useState<LiveSubTab>('agora');
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [adapter, setAdapter] = useState<AdapterStatus | null>(null);
  const [categories, setCategories] = useState<LiveCategory[]>([]);
  const [gifts, setGifts] = useState<LiveGift[]>([]);
  const [streams, setStreams] = useState<LiveStreamItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'live' | 'scheduled' | 'ended'>('all');
  const [followingOnly, setFollowingOnly] = useState(false);

  // Studio form state
  const [fTitle, setFTitle] = useState('');
  const [fDesc, setFDesc] = useState('');
  const [fCategoryId, setFCategoryId] = useState<number | ''>('');
  const [fVisibility, setFVisibility] = useState<'public' | 'followers' | 'private'>('public');
  const [fPlaybackUrl, setFPlaybackUrl] = useState('');
  const [fSlowMode, setFSlowMode] = useState(0);
  const [fFollowersChat, setFFollowersChat] = useState(false);
  const [fRecording, setFRecording] = useState(false);
  const [fScheduleMode, setFScheduleMode] = useState(false);
  const [fScheduledAt, setFScheduledAt] = useState('');
  const [creatingStream, setCreatingStream] = useState(false);
  const [createdKeyOnce, setCreatedKeyOnce] = useState<{ key: string; ingestUrl: string | null; streamId: number } | null>(null);

  // Local camera preview (honestly labeled as browser preview when media server unset)
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localMediaStreamRef = useRef<MediaStream | null>(null);
  const [previewActive, setPreviewActive] = useState(false);
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(true);
  const [screenSharing, setScreenSharing] = useState(false);

  // Active watch room
  const [activeStream, setActiveStream] = useState<LiveStreamItem | null>(null);
  const [activeMessages, setActiveMessages] = useState<LiveChatMsg[]>([]);
  const [activeBattle, setActiveBattle] = useState<LiveBattle | null>(null);
  const [pinnedBody, setPinnedBody] = useState<string | null>(null);
  const [chatInput, setChatInput] = useState('');
  const [sendingChat, setSendingChat] = useState(false);
  const [giftDrawerOpen, setGiftDrawerOpen] = useState(false);
  const [sendingGift, setSendingGift] = useState(false);
  const [giftBanner, setGiftBanner] = useState<{ sender: string; emoji: string; name: string } | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('Konten tidak pantas');
  const [reportNote, setReportNote] = useState('');
  const [battleRemaining, setBattleRemaining] = useState(0);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  // Wallet, Rankings, Creator Dashboard
  const [wallet, setWallet] = useState<{ coinBalance: number; creatorDiamonds: number }>({
    coinBalance: 0,
    creatorDiamonds: 0,
  });
  const [walletTxs, setWalletTxs] = useState<WalletTx[]>([]);
  const [rankings, setRankings] = useState<{
    topCreators: Array<{ userId: number; displayName: string; avatarUrl: string | null; totalGiftCoins: number; totalLikes: number; sessions: number }>;
    topSupporters: Array<{ userId: number; displayName: string; avatarUrl: string | null; totalCoinsSent: number }>;
  }>({ topCreators: [], topSupporters: [] });
  const [creatorStats, setCreatorStats] = useState<CreatorStats | null>(null);
  const [creatorRecent, setCreatorRecent] = useState<Array<{ id: number; title: string; status: string; totalLikes: number; totalGiftCoins: number; peakViewers: number }>>([]);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const stopLocalPreview = useCallback(() => {
    if (localMediaStreamRef.current) {
      for (const track of localMediaStreamRef.current.getTracks()) track.stop();
      localMediaStreamRef.current = null;
    }
    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    setPreviewActive(false);
    setScreenSharing(false);
  }, []);

  useEffect(() => {
    return () => {
      stopLocalPreview();
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, [stopLocalPreview]);

  const loadConfig = useCallback(async () => {
    try {
      const res = await authFetch('/api/live/config');
      if (!res.ok) return;
      const data = (await res.json()) as {
        adapter: AdapterStatus;
        categories: LiveCategory[];
        gifts: LiveGift[];
      };
      setAdapter(data.adapter);
      setCategories(data.categories || []);
      setGifts(data.gifts || []);
      if (data.categories?.[0]) {
        setFCategoryId((prev) => (prev === '' ? data.categories[0]!.id : prev));
      }
    } catch {
      // silent
    }
  }, []);

  const loadStreams = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (selectedCategoryId) params.set('categoryId', String(selectedCategoryId));
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      if (followingOnly) params.set('following', '1');
      const res = await authFetch(`/api/live/streams?${params.toString()}`);
      if (!res.ok) return;
      const data = (await res.json()) as { streams?: LiveStreamItem[] };
      setStreams(data.streams || []);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, selectedCategoryId, searchQuery, followingOnly]);

  const loadWallet = useCallback(async () => {
    const res = await authFetch('/api/live/wallet');
    if (!res.ok) return;
    const data = (await res.json()) as {
      wallet: { coinBalance: number; creatorDiamonds: number };
      transactions: WalletTx[];
    };
    setWallet(data.wallet);
    setWalletTxs(data.transactions || []);
  }, []);

  const loadRankings = useCallback(async () => {
    const res = await authFetch('/api/live/rankings');
    if (!res.ok) return;
    const data = (await res.json()) as typeof rankings;
    setRankings({
      topCreators: data.topCreators || [],
      topSupporters: data.topSupporters || [],
    });
  }, []);

  const loadCreatorStats = useCallback(async () => {
    const res = await authFetch('/api/live/creator/stats');
    if (!res.ok) return;
    const data = (await res.json()) as {
      stats: CreatorStats;
      recentStreams: typeof creatorRecent;
    };
    setCreatorStats(data.stats);
    setCreatorRecent(data.recentStreams || []);
  }, []);

  useEffect(() => {
    void loadConfig();
    void loadStreams();
    void loadWallet();
  }, [loadConfig, loadStreams, loadWallet]);

  useEffect(() => {
    if (subTab === 'rankings') void loadRankings();
    if (subTab === 'creator') void loadCreatorStats();
    if (subTab === 'wallet') void loadWallet();
  }, [subTab, loadRankings, loadCreatorStats, loadWallet]);

  const openStream = useCallback(
    async (streamId: number) => {
      setError(null);
      const res = await authFetch(`/api/live/streams/${streamId}`);
      const data = (await res.json().catch(() => null)) as {
        error?: string;
        stream?: LiveStreamItem;
        messages?: LiveChatMsg[];
        activeBattle?: LiveBattle | null;
      } | null;
      if (!res.ok || !data?.stream) {
        setError(data?.error || (isEn ? 'Could not open stream.' : 'Gagal membuka siaran.'));
        return;
      }
      setActiveStream(data.stream);
      setActiveMessages(data.messages || []);
      const pinned = (data.messages || []).find((m) => m.isPinned);
      setPinnedBody(pinned?.body ?? null);
      setActiveBattle(data.activeBattle ?? null);
      setGiftDrawerOpen(false);
      onSendWs?.({ type: 'live:join', streamId });
    },
    [isEn, onSendWs],
  );

  const closeActiveStream = useCallback(() => {
    if (activeStream) {
      onSendWs?.({ type: 'live:leave', streamId: activeStream.id });
    }
    setActiveStream(null);
    setActiveMessages([]);
    setActiveBattle(null);
    setPinnedBody(null);
    setGiftDrawerOpen(false);
    void loadStreams();
  }, [activeStream, onSendWs, loadStreams]);

  // Listen for real-time live:* WebSocket events forwarded by ChatWorkspace
  useEffect(() => {
    const onLiveEvent = (ev: Event) => {
      const custom = ev as CustomEvent<Record<string, unknown>>;
      const data = custom.detail;
      if (!data) return;
      const type = String(data['type'] || '');
      const sid = Number(data['streamId']);

      if (type === 'live:stream_updated') {
        void loadStreams();
        if (activeStream && sid === activeStream.id) {
          setActiveStream((prev) =>
            prev
              ? {
                  ...prev,
                  status: (data['status'] as LiveStreamItem['status']) || prev.status,
                  slowModeSec:
                    typeof data['slowModeSec'] === 'number' ? data['slowModeSec'] : prev.slowModeSec,
                  followersOnlyChat:
                    typeof data['followersOnlyChat'] === 'boolean'
                      ? data['followersOnlyChat']
                      : prev.followersOnlyChat,
                }
              : null,
          );
          if (data['terminatedByAdmin']) {
            notify(isEn ? 'This stream was ended by an admin.' : 'Siaran ini dihentikan oleh admin.');
          }
        }
        return;
      }

      if (type === 'live:viewers') {
        const count = Number(data['viewerCount'] ?? 0);
        setStreams((prev) => prev.map((s) => (s.id === sid ? { ...s, viewerCount: count } : s)));
        if (activeStream && sid === activeStream.id) {
          setActiveStream((prev) => (prev ? { ...prev, viewerCount: count } : null));
        }
        return;
      }

      if (type === 'live:like') {
        const totalLikes = Number(data['totalLikes'] ?? 0);
        setStreams((prev) => prev.map((s) => (s.id === sid ? { ...s, totalLikes } : s)));
        if (activeStream && sid === activeStream.id) {
          setActiveStream((prev) => (prev ? { ...prev, totalLikes } : null));
        }
        return;
      }

      if (type === 'live:chat' && activeStream && sid === activeStream.id) {
        const msg = data['message'] as LiveChatMsg | undefined;
        if (msg && typeof msg.id === 'number') {
          setActiveMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
        }
        return;
      }

      if (type === 'live:chat_deleted' && activeStream && sid === activeStream.id) {
        const msgId = Number(data['messageId']);
        setActiveMessages((prev) => prev.filter((m) => m.id !== msgId));
        return;
      }

      if (type === 'live:chat_pinned' && activeStream && sid === activeStream.id) {
        setPinnedBody(typeof data['body'] === 'string' ? data['body'] : null);
        return;
      }

      if (type === 'live:gift' && activeStream && sid === activeStream.id) {
        const msg = data['message'] as LiveChatMsg | undefined;
        const gift = data['gift'] as LiveGift | undefined;
        const sender = String(data['senderName'] || 'Penonton');
        if (msg) {
          setActiveMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
        }
        if (gift) {
          setGiftBanner({ sender, emoji: gift.emoji, name: gift.name });
          window.setTimeout(() => setGiftBanner(null), 2800);
          setActiveStream((prev) =>
            prev ? { ...prev, totalGiftCoins: prev.totalGiftCoins + gift.coinPrice } : null,
          );
        }
        if (data['battle']) {
          setActiveBattle(data['battle'] as LiveBattle);
        }
        return;
      }

      if (type === 'live:battle' && activeStream && sid === activeStream.id) {
        const b = data['battle'] as LiveBattle | undefined;
        setActiveBattle(b && b.status === 'active' ? b : null);
      }
    };
    window.addEventListener('obrol:live-ws', onLiveEvent);
    return () => window.removeEventListener('obrol:live-ws', onLiveEvent);
  }, [activeStream, isEn, loadStreams, notify]);

  useEffect(() => {
    chatScrollRef.current?.scrollTo({ top: chatScrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [activeMessages.length]);

  // Countdown for active PK Battle
  useEffect(() => {
    if (!activeBattle || activeBattle.status !== 'active') {
      setBattleRemaining(0);
      return;
    }
    const update = () => {
      const endMs = new Date(activeBattle.startedAt).getTime() + activeBattle.durationSec * 1000;
      setBattleRemaining(Math.max(0, Math.floor((endMs - Date.now()) / 1000)));
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [activeBattle]);

  // Browser local camera/screen preview
  const startCameraPreview = async () => {
    try {
      stopLocalPreview();
      const media = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      localMediaStreamRef.current = media;
      if (localVideoRef.current) localVideoRef.current.srcObject = media;
      setPreviewActive(true);
      setCamEnabled(true);
      setMicEnabled(true);
      setScreenSharing(false);
    } catch {
      setError(
        isEn
          ? 'Could not access camera or microphone. Allow browser permissions and try again.'
          : 'Tidak dapat mengakses kamera atau mikrofon. Izinkan akses di browser Anda.',
      );
    }
  };

  const startScreenSharePreview = async () => {
    try {
      stopLocalPreview();
      const media = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      localMediaStreamRef.current = media;
      if (localVideoRef.current) localVideoRef.current.srcObject = media;
      setPreviewActive(true);
      setScreenSharing(true);
    } catch {
      // User cancelled screen picker
    }
  };

  const toggleMic = () => {
    const tracks = localMediaStreamRef.current?.getAudioTracks() || [];
    const next = !micEnabled;
    tracks.forEach((t) => {
      t.enabled = next;
    });
    setMicEnabled(next);
  };

  const toggleCam = () => {
    const tracks = localMediaStreamRef.current?.getVideoTracks() || [];
    const next = !camEnabled;
    tracks.forEach((t) => {
      t.enabled = next;
    });
    setCamEnabled(next);
  };

  const handleCreateStream = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setCreatingStream(true);
    try {
      const res = await authFetch('/api/live/streams', {
        method: 'POST',
        body: JSON.stringify({
          title: fTitle,
          description: fDesc,
          categoryId: fCategoryId || null,
          visibility: fVisibility,
          playbackUrl: fPlaybackUrl.trim() || null,
          slowModeSec: fSlowMode,
          followersOnlyChat: fFollowersChat,
          isRecording: fRecording,
          startNow: !fScheduleMode,
          scheduledAt: fScheduleMode && fScheduledAt ? fScheduledAt : null,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        error?: string;
        stream?: { id: number };
        streamKey?: string;
        rtmpIngestUrl?: string | null;
      } | null;
      if (!res.ok || !data?.stream) {
        setError(data?.error || (isEn ? 'Failed to create stream.' : 'Gagal membuat siaran.'));
        return;
      }
      setFTitle('');
      setFDesc('');
      setFPlaybackUrl('');
      if (data.streamKey) {
        setCreatedKeyOnce({
          key: data.streamKey,
          ingestUrl: data.rtmpIngestUrl ?? null,
          streamId: data.stream.id,
        });
      }
      notify(fScheduleMode ? (isEn ? 'Stream scheduled!' : 'Jadwal live tersimpan!') : isEn ? 'Stream created!' : 'Siaran live aktif!');
      await loadStreams();
      if (!fScheduleMode) {
        await openStream(data.stream.id);
      }
    } finally {
      setCreatingStream(false);
    }
  };

  const handleEndStream = async (streamId: number) => {
    const res = await authFetch(`/api/live/streams/${streamId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'ended' }),
    });
    if (res.ok) {
      notify(isEn ? 'Stream ended.' : 'Siaran diakhiri.');
      closeActiveStream();
    }
  };

  const handleSendChat = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeStream || !chatInput.trim() || sendingChat) return;
    setSendingChat(true);
    try {
      const res = await authFetch(`/api/live/streams/${activeStream.id}/chat`, {
        method: 'POST',
        body: JSON.stringify({ body: chatInput.trim() }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string; message?: LiveChatMsg } | null;
      if (!res.ok) {
        notify(data?.error || (isEn ? 'Failed to send comment.' : 'Gagal mengirim komentar.'));
        return;
      }
      setChatInput('');
      if (data?.message) {
        setActiveMessages((prev) =>
          prev.some((m) => m.id === data.message!.id) ? prev : [...prev, data.message!],
        );
      }
    } finally {
      setSendingChat(false);
    }
  };

  const handleSendGift = async (gift: LiveGift) => {
    if (!activeStream || sendingGift) return;
    setSendingGift(true);
    try {
      const res = await authFetch(`/api/live/streams/${activeStream.id}/gift`, {
        method: 'POST',
        body: JSON.stringify({
          giftCode: gift.code,
          idempotencyKey: `${user.id}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        }),
      });
      const data = (await res.json().catch(() => null)) as { error?: string; coinBalance?: number } | null;
      if (!res.ok) {
        notify(data?.error || (isEn ? 'Gift failed.' : 'Gagal mengirim gift.'));
        return;
      }
      if (typeof data?.coinBalance === 'number') {
        setWallet((prev) => ({ ...prev, coinBalance: data.coinBalance! }));
      }
      setGiftDrawerOpen(false);
    } finally {
      setSendingGift(false);
    }
  };

  const handleToggleFollow = async (creatorId: number) => {
    const res = await authFetch(`/api/live/follow/${creatorId}`, { method: 'POST' });
    if (!res.ok) return;
    const data = (await res.json()) as { isFollowing: boolean };
    if (activeStream && activeStream.hostId === creatorId) {
      setActiveStream((prev) =>
        prev
          ? {
              ...prev,
              isFollowingHost: data.isFollowing,
              followerCount: Math.max(0, (prev.followerCount ?? 0) + (data.isFollowing ? 1 : -1)),
            }
          : null,
      );
    }
    notify(data.isFollowing ? (isEn ? 'Following creator' : 'Mengikuti kreator') : isEn ? 'Unfollowed' : 'Berhenti mengikuti');
  };

  const handleLike = async () => {
    if (!activeStream) return;
    const res = await authFetch(`/api/live/streams/${activeStream.id}/like`, { method: 'POST' });
    if (res.ok) {
      const data = (await res.json()) as { totalLikes: number };
      setActiveStream((prev) => (prev ? { ...prev, totalLikes: data.totalLikes } : null));
    }
  };

  const handleStartBattle = async () => {
    if (!activeStream) return;
    const res = await authFetch('/api/live/battles', {
      method: 'POST',
      body: JSON.stringify({ streamId: activeStream.id, durationSec: 180 }),
    });
    const data = (await res.json().catch(() => null)) as { error?: string; battle?: LiveBattle } | null;
    if (!res.ok || !data?.battle) {
      notify(data?.error || (isEn ? 'Could not start PK Battle.' : 'Gagal memulai PK Battle.'));
      return;
    }
    setActiveBattle(data.battle);
    notify(isEn ? 'PK Battle started!' : 'PK Battle dimulai!');
  };

  const handleEndBattle = async () => {
    if (!activeBattle) return;
    const res = await authFetch(`/api/live/battles/${activeBattle.id}/end`, { method: 'POST' });
    if (res.ok) {
      setActiveBattle(null);
      notify(isEn ? 'PK Battle ended.' : 'PK Battle selesai.');
    }
  };

  const handleSubmitReport = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeStream) return;
    const res = await authFetch(`/api/live/streams/${activeStream.id}/report`, {
      method: 'POST',
      body: JSON.stringify({ reason: reportReason, note: reportNote }),
    });
    if (res.ok) {
      setReportOpen(false);
      setReportNote('');
      notify(isEn ? 'Report sent to Admin Panel.' : 'Laporan dikirim ke Panel Admin.');
    }
  };

  const liveCount = useMemo(() => streams.filter((s) => s.status === 'live').length, [streams]);

  const battleSplit = activeBattle
    ? computeBattleSplit(activeBattle.hostScore, activeBattle.challengerScore)
    : { hostPct: 50, challengerPct: 50 };

  return (
    <div className="relative flex h-full w-full flex-col bg-[#F2F2F7] dark:bg-black overflow-hidden">
      {/* Header */}
      <header className="ios-glass sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2.5 px-4 sm:px-6 pt-3 pb-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[13px] bg-gradient-to-br from-rose-500 to-orange-500 text-white shadow-xs">
            <Radio className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-[24px] sm:text-[28px] font-bold tracking-[-0.03em] text-black dark:text-white leading-none">
                Obrol Live
              </h1>
              {liveCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2 py-0.5 text-[10.5px] font-bold text-rose-600 dark:text-rose-400">
                  <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-pulse" />
                  {liveCount} LIVE
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11.5px] text-[#8E8E93] truncate">
              {isEn
                ? 'Live discovery, studio, PK battle, gifts & wallet ledger'
                : 'Siaran langsung, studio, PK battle, gift & buku besar koin'}
            </p>
          </div>
        </div>

        {/* Sub-tabs */}
        <div className="flex items-center gap-0.5 rounded-[10px] bg-[#767680]/12 dark:bg-[#2C2C2E] p-0.5 overflow-x-auto max-w-full">
          {(
            [
              { key: 'agora', label: 'Agora Live', icon: Radio },
              { key: 'discover', label: isEn ? 'Discover' : 'Jelajahi', icon: Flame },
              { key: 'studio', label: 'Studio', icon: Video },
              { key: 'wallet', label: isEn ? 'Wallet' : 'Dompet', icon: Wallet },
              { key: 'rankings', label: 'Ranking', icon: Trophy },
              { key: 'creator', label: isEn ? 'Creator' : 'Kreator', icon: BarChart3 },
              { key: 'status', label: isEn ? 'System' : 'Status', icon: Activity },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setSubTab(tab.key)}
                className={`h-8 inline-flex shrink-0 items-center gap-1 rounded-[8px] px-2.5 text-[12px] font-medium transition-all cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-[#636366] text-black dark:text-white shadow-[0_1px_3px_rgba(0,0,0,0.14)]'
                    : 'text-[#6D6D72] dark:text-[#AEAEB2]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      {error && (
        <div className="mx-4 mt-3 rounded-[12px] border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/60 px-3 py-2 text-xs text-red-700 dark:text-red-300 flex justify-between items-center gap-2 shrink-0">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="underline cursor-pointer">
            {isEn ? 'Close' : 'Tutup'}
          </button>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto chat-scrollbar ios-momentum-scroll px-3.5 sm:px-6 pt-4 pb-24 md:pb-10 max-w-5xl w-full mx-auto space-y-4">
        {subTab === 'agora' && <AgoraLiveBroadcast />}
        {subTab === 'discover' && (
          <>
            {/* Honest infra banner */}
            {adapter && !adapter.configured && (
              <div className="rounded-[14px] border border-amber-500/25 bg-amber-500/10 px-3.5 py-2.5 text-[12px] text-amber-800 dark:text-amber-200 flex items-start gap-2.5">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-semibold">
                    {isEn
                      ? 'External media server is not configured yet'
                      : 'Server media RTMP / HLS / LiveKit belum dikonfigurasi'}
                  </p>
                  <p className="opacity-90">
                    {isEn
                      ? 'Real-time live chat, PK battle, gifts ledger, moderation, and local camera preview work right now. Configure LIVE_RTMP_INGEST_URL & LIVE_HLS_BASE_URL (or LIVEKIT_URL) for public broadcast delivery.'
                      : 'Live chat real-time, PK battle, gift & ledger, moderasi, dan preview kamera lokal sudah berfungsi penuh. Atur LIVE_RTMP_INGEST_URL & LIVE_HLS_BASE_URL (atau LIVEKIT_URL) untuk siaran publik skala besar.'}
                  </p>
                </div>
              </div>
            )}

            {/* Search & filters */}
            <div className="flex flex-col sm:flex-row gap-2">
              <div className="flex flex-1 items-center gap-2 rounded-[12px] ios-grouped-card px-3 h-10">
                <Search className="h-4 w-4 text-[#8E8E93] shrink-0" />
                <input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={isEn ? 'Search live streams...' : 'Cari siaran live atau deskripsi...'}
                  className="flex-1 bg-transparent text-[13px] text-black dark:text-white placeholder:text-[#8E8E93] outline-none min-w-0"
                />
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto">
                {(['all', 'live', 'scheduled', 'ended'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setStatusFilter(s)}
                    className={`h-9 shrink-0 rounded-full px-3 text-[11.5px] font-semibold cursor-pointer ${
                      statusFilter === s
                        ? 'ios-accent-bg text-white'
                        : 'ios-grouped-card text-[#6D6D72] dark:text-[#AEAEB2]'
                    }`}
                  >
                    {s === 'all'
                      ? isEn ? 'All' : 'Semua'
                      : s === 'live'
                        ? 'LIVE'
                        : s === 'scheduled'
                          ? isEn ? 'Scheduled' : 'Terjadwal'
                          : isEn ? 'Ended' : 'Selesai'}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setFollowingOnly((v) => !v)}
                  className={`h-9 shrink-0 rounded-full px-3 text-[11.5px] font-semibold cursor-pointer ${
                    followingOnly
                      ? 'bg-rose-500 text-white'
                      : 'ios-grouped-card text-[#6D6D72] dark:text-[#AEAEB2]'
                  }`}
                >
                  {isEn ? 'Following' : 'Diikuti'}
                </button>
                <button
                  type="button"
                  onClick={() => void loadStreams()}
                  aria-label="Refresh"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full ios-grouped-card text-[#6D6D72] cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Category pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setSelectedCategoryId(null)}
                className={`h-7.5 shrink-0 rounded-full px-3 text-[11.5px] font-semibold cursor-pointer ${
                  selectedCategoryId === null
                    ? 'bg-black dark:bg-white text-white dark:text-black'
                    : 'bg-black/[0.06] dark:bg-white/[0.08] text-[#6D6D72] dark:text-[#AEAEB2]'
                }`}
              >
                {isEn ? 'All Categories' : 'Semua Kategori'}
              </button>
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategoryId(cat.id)}
                  className={`h-7.5 shrink-0 rounded-full px-3 text-[11.5px] font-semibold cursor-pointer ${
                    selectedCategoryId === cat.id
                      ? 'bg-black dark:bg-white text-white dark:text-black'
                      : 'bg-black/[0.06] dark:bg-white/[0.08] text-[#6D6D72] dark:text-[#AEAEB2]'
                  }`}
                >
                  {cat.name}
                </button>
              ))}
            </div>

            {loading ? (
              <div className="py-12 flex items-center justify-center gap-2 text-xs text-[#8E8E93]">
                <Loader2 className="h-4 w-4 animate-spin" /> {isEn ? 'Loading streams...' : 'Memuat siaran...'}
              </div>
            ) : streams.length === 0 ? (
              <div className="ios-grouped-card p-10 text-center space-y-3">
                <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-rose-500/12 text-rose-500">
                  <Radio className="h-6 w-6" />
                </span>
                <div className="space-y-1">
                  <h3 className="text-[15px] font-semibold text-black dark:text-white">
                    {isEn ? 'No live streams yet' : 'Belum ada siaran live'}
                  </h3>
                  <p className="text-[12.5px] text-[#8E8E93] max-w-md mx-auto">
                    {isEn
                      ? 'Start the first broadcast or schedule an upcoming session from Studio.'
                      : 'Mulai siaran pertama atau jadwalkan sesi live dari tab Studio.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSubTab('studio')}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-gradient-to-r from-rose-500 to-orange-500 px-4 text-[12.5px] font-semibold text-white cursor-pointer"
                >
                  <Video className="h-4 w-4" />
                  {isEn ? 'Open Live Studio' : 'Buka Studio Live'}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {streams.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => void openStream(st.id)}
                    className="ios-grouped-card overflow-hidden text-left hover:scale-[1.01] transition-transform cursor-pointer group"
                  >
                    <div className="relative h-36 w-full bg-gradient-to-br from-slate-900 via-slate-800 to-rose-950 p-3 flex flex-col justify-between text-white">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                            st.status === 'live'
                              ? 'bg-rose-500 text-white'
                              : st.status === 'scheduled'
                                ? 'bg-amber-500/90 text-white'
                                : 'bg-white/20 text-white'
                          }`}
                        >
                          {st.status === 'live' && <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" />}
                          {st.status === 'live' ? 'LIVE' : st.status === 'scheduled' ? 'Jadwal' : 'Selesai'}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-black/45 px-2 py-0.5 text-[10.5px] font-semibold">
                          <Eye className="h-3 w-3" /> {formatCompactNumber(st.viewerCount)}
                        </span>
                      </div>
                      <div className="space-y-0.5">
                        {st.categoryName && (
                          <span className="text-[10px] uppercase tracking-wide text-white/70">{st.categoryName}</span>
                        )}
                        <div className="text-[14px] font-bold leading-snug line-clamp-2">{st.title}</div>
                      </div>
                    </div>
                    <div className="p-3 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Avatar name={st.host.displayName} avatarUrl={st.host.avatarUrl} seed={st.host.uid} size="sm" />
                        <div className="min-w-0">
                          <div className="truncate text-[12.5px] font-semibold text-black dark:text-white">
                            {st.host.displayName}
                          </div>
                          <div className="text-[10.5px] text-[#8E8E93] flex items-center gap-2">
                            <span className="inline-flex items-center gap-0.5">
                              <Heart className="h-3 w-3 text-rose-500" /> {formatCompactNumber(st.totalLikes)}
                            </span>
                            <span className="inline-flex items-center gap-0.5">
                              <Coins className="h-3 w-3 text-amber-500" /> {formatCompactNumber(st.totalGiftCoins)}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        {subTab === 'studio' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Local camera/screen preview */}
            <section className="ios-grouped-card p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[15px] font-bold text-black dark:text-white">
                  {isEn ? 'Browser Preview' : 'Preview Kamera & Layar'}
                </h2>
                <span className="text-[10.5px] font-semibold rounded-full bg-black/[0.06] dark:bg-white/[0.1] px-2.5 py-0.5 text-[#6D6D72] dark:text-[#AEAEB2]">
                  {adapter?.configured ? adapter.provider.toUpperCase() : isEn ? 'Local Preview' : 'Lokal Browser'}
                </span>
              </div>
              <div className="relative aspect-video w-full rounded-[14px] overflow-hidden bg-slate-950 flex items-center justify-center">
                <video
                  ref={localVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className={`h-full w-full object-cover ${previewActive ? 'block' : 'hidden'}`}
                />
                {!previewActive && (
                  <div className="text-center text-white/65 space-y-2 p-4">
                    <Camera className="h-8 w-8 mx-auto opacity-70" />
                    <p className="text-xs">
                      {isEn
                        ? 'Test your camera, mic, or screen share before starting a stream.'
                        : 'Uji kamera, mikrofon, atau berbagi layar sebelum mulai live.'}
                    </p>
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void startCameraPreview()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full ios-accent-bg px-3.5 text-[12px] font-semibold text-white cursor-pointer"
                >
                  <Camera className="h-3.5 w-3.5" /> {isEn ? 'Camera' : 'Kamera'}
                </button>
                <button
                  type="button"
                  onClick={() => void startScreenSharePreview()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-black/[0.07] dark:bg-white/[0.1] px-3.5 text-[12px] font-semibold text-black dark:text-white cursor-pointer"
                >
                  <MonitorUp className="h-3.5 w-3.5" /> {screenSharing ? 'Sharing...' : isEn ? 'Share Screen' : 'Layar'}
                </button>
                {previewActive && (
                  <>
                    <button
                      type="button"
                      onClick={toggleMic}
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-full cursor-pointer ${
                        micEnabled ? 'bg-black/[0.07] dark:bg-white/[0.1]' : 'bg-red-500/20 text-red-500'
                      }`}
                    >
                      {micEnabled ? <Mic className="h-4 w-4" /> : <MicOff className="h-4 w-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={toggleCam}
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-full cursor-pointer ${
                        camEnabled ? 'bg-black/[0.07] dark:bg-white/[0.1]' : 'bg-red-500/20 text-red-500'
                      }`}
                    >
                      {camEnabled ? <Camera className="h-4 w-4" /> : <CameraOff className="h-4 w-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={stopLocalPreview}
                      className="inline-flex h-9 items-center gap-1 rounded-full bg-red-500/15 px-3 text-[12px] font-semibold text-red-600 dark:text-red-400 cursor-pointer"
                    >
                      <Square className="h-3 w-3 fill-current" /> Stop
                    </button>
                  </>
                )}
              </div>

              {createdKeyOnce && (
                <div className="rounded-[12px] border border-emerald-500/30 bg-emerald-500/10 p-3 space-y-1.5 text-[12px]">
                  <div className="flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300">
                    <KeyRound className="h-4 w-4" /> {isEn ? 'Stream Key (shown once)' : 'Stream Key (tampil 1x saja)'}
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[11px] bg-black/10 dark:bg-black/30 rounded-[8px] px-2.5 py-1.5">
                    <span className="truncate flex-1">{createdKeyOnce.key}</span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(createdKeyOnce.key).catch(() => {});
                        notify(isEn ? 'Stream key copied' : 'Stream key disalin');
                      }}
                      className="cursor-pointer shrink-0"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p className="text-[11px] text-[#6D6D72] dark:text-[#AEAEB2]">
                    Ingest: {createdKeyOnce.ingestUrl || (isEn ? 'Not configured (set LIVE_RTMP_INGEST_URL)' : 'Belum diatur (set LIVE_RTMP_INGEST_URL)')}
                  </p>
                </div>
              )}
            </section>

            {/* Go Live / Schedule Form */}
            <form onSubmit={handleCreateStream} className="ios-grouped-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-[15px] font-bold text-black dark:text-white">
                  {fScheduleMode ? (isEn ? 'Schedule Live' : 'Jadwalkan Live') : isEn ? 'Start Live Session' : 'Mulai Sesi Live'}
                </h2>
                <button
                  type="button"
                  onClick={() => setFScheduleMode((v) => !v)}
                  className="text-[11.5px] font-semibold ios-accent-text cursor-pointer"
                >
                  {fScheduleMode ? (isEn ? 'Go Live Now' : 'Live Sekarang') : isEn ? 'Schedule Instead' : 'Buat Jadwal'}
                </button>
              </div>

              <input
                required
                minLength={3}
                maxLength={100}
                value={fTitle}
                onChange={(e) => setFTitle(e.target.value)}
                placeholder={isEn ? 'Stream title (3–100 chars)' : 'Judul siaran (3–100 karakter)'}
                className="w-full h-10 rounded-[11px] bg-[#E5E5EA]/70 dark:bg-[#2C2C2E] px-3 text-[13px] text-black dark:text-white outline-none"
              />
              <textarea
                rows={2}
                maxLength={500}
                value={fDesc}
                onChange={(e) => setFDesc(e.target.value)}
                placeholder={isEn ? 'Description (optional)' : 'Deskripsi singkat (opsional)'}
                className="w-full rounded-[11px] bg-[#E5E5EA]/70 dark:bg-[#2C2C2E] p-3 text-[13px] text-black dark:text-white outline-none resize-none"
              />

              <div className="grid grid-cols-2 gap-2">
                <select
                  value={fCategoryId}
                  onChange={(e) => setFCategoryId(e.target.value ? Number(e.target.value) : '')}
                  className="h-10 rounded-[11px] bg-[#E5E5EA]/70 dark:bg-[#2C2C2E] px-3 text-[12.5px] text-black dark:text-white outline-none"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  value={fVisibility}
                  onChange={(e) => setFVisibility(e.target.value as 'public' | 'followers' | 'private')}
                  className="h-10 rounded-[11px] bg-[#E5E5EA]/70 dark:bg-[#2C2C2E] px-3 text-[12.5px] text-black dark:text-white outline-none"
                >
                  <option value="public">{isEn ? 'Public' : 'Publik'}</option>
                  <option value="followers">{isEn ? 'Followers Only' : 'Khusus Pengikut'}</option>
                  <option value="private">{isEn ? 'Private' : 'Privat'}</option>
                </select>
              </div>

              <input
                type="url"
                value={fPlaybackUrl}
                onChange={(e) => setFPlaybackUrl(e.target.value)}
                placeholder={
                  isEn
                    ? 'External HLS / video playback URL (optional)'
                    : 'URL playback HLS / video eksternal (opsional)'
                }
                className="w-full h-10 rounded-[11px] bg-[#E5E5EA]/70 dark:bg-[#2C2C2E] px-3 text-[12.5px] text-black dark:text-white font-mono outline-none"
              />

              {fScheduleMode && (
                <input
                  type="datetime-local"
                  value={fScheduledAt}
                  onChange={(e) => setFScheduledAt(e.target.value)}
                  className="w-full h-10 rounded-[11px] bg-[#E5E5EA]/70 dark:bg-[#2C2C2E] px-3 text-[12.5px] text-black dark:text-white outline-none"
                />
              )}

              <div className="grid grid-cols-2 gap-2 text-[12px]">
                <label className="flex items-center justify-between gap-2 rounded-[10px] bg-black/[0.04] dark:bg-white/[0.05] px-3 py-2">
                  <span>Slow mode (d)</span>
                  <input
                    type="number"
                    min={0}
                    max={120}
                    value={fSlowMode}
                    onChange={(e) => setFSlowMode(Number(e.target.value) || 0)}
                    className="w-12 text-right bg-transparent outline-none font-semibold"
                  />
                </label>
                <label className="flex items-center gap-2 rounded-[10px] bg-black/[0.04] dark:bg-white/[0.05] px-3 py-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={fFollowersChat}
                    onChange={(e) => setFFollowersChat(e.target.checked)}
                  />
                  <span>{isEn ? 'Followers chat' : 'Chat pengikut'}</span>
                </label>
              </div>

              <label className="flex items-center gap-2 text-[12px] text-[#6D6D72] dark:text-[#AEAEB2] cursor-pointer">
                <input
                  type="checkbox"
                  checked={fRecording}
                  onChange={(e) => setFRecording(e.target.checked)}
                />
                <span>{isEn ? 'Mark for recording (requires VOD pipeline)' : 'Tandai untuk rekaman VOD (butuh media server)'}</span>
              </label>

              <button
                type="submit"
                disabled={creatingStream}
                className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-[13px] bg-gradient-to-r from-rose-500 to-orange-500 text-[13.5px] font-bold text-white cursor-pointer disabled:opacity-60"
              >
                {creatingStream ? <Loader2 className="h-4 w-4 animate-spin" /> : <Radio className="h-4 w-4" />}
                {fScheduleMode ? (isEn ? 'Save Schedule' : 'Simpan Jadwal Live') : isEn ? 'Create & Go Live' : 'Buat & Mulai Live'}
              </button>
            </form>
          </div>
        )}

        {subTab === 'wallet' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="ios-grouped-card p-5 space-y-1">
                <div className="text-[11.5px] font-semibold uppercase tracking-wide text-[#8E8E93]">
                  {isEn ? 'Coin Balance (Server Ledger)' : 'Saldo Koin (Ledger Server)'}
                </div>
                <div className="text-3xl font-bold text-black dark:text-white flex items-center gap-2">
                  <Coins className="h-6 w-6 text-amber-500" />
                  {wallet.coinBalance.toLocaleString('id-ID')}
                </div>
                <p className="text-[11.5px] text-[#8E8E93]">
                  {adapter?.paymentAdapter.configured
                    ? `Adapter ${adapter.paymentAdapter.provider.toUpperCase()} terdeteksi.`
                    : isEn
                      ? 'No fake top-up. Configure MIDTRANS_SERVER_KEY / XENDIT_SECRET_KEY / STRIPE_SECRET_KEY for real purchases.'
                      : 'Tidak ada top-up palsu. Atur MIDTRANS_SERVER_KEY / XENDIT_SECRET_KEY / STRIPE_SECRET_KEY untuk pembelian nyata.'}
                </p>
              </div>
              <div className="ios-grouped-card p-5 space-y-1">
                <div className="text-[11.5px] font-semibold uppercase tracking-wide text-[#8E8E93]">
                  {isEn ? 'Creator Diamonds Earned' : 'Diamond Kreator Diperoleh'}
                </div>
                <div className="text-3xl font-bold text-black dark:text-white flex items-center gap-2">
                  <Gift className="h-6 w-6 text-rose-500" />
                  {wallet.creatorDiamonds.toLocaleString('id-ID')}
                </div>
                <p className="text-[11.5px] text-[#8E8E93]">
                  {isEn
                    ? `Platform commission: ${adapter?.commissionPct ?? 30}%`
                    : `Komisi platform: ${adapter?.commissionPct ?? 30}%`}
                </p>
              </div>
            </div>

            <section className="ios-grouped-card p-4 space-y-3">
              <h3 className="text-[13px] font-bold text-black dark:text-white">
                {isEn ? 'Virtual Gift Catalog' : 'Katalog Gift Virtual'}
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
                {gifts.map((g) => (
                  <div key={g.id} className="rounded-[12px] bg-black/[0.04] dark:bg-white/[0.06] p-3 text-center space-y-1">
                    <div className="text-2xl">{g.emoji}</div>
                    <div className="text-[12px] font-semibold text-black dark:text-white">{g.name}</div>
                    <div className="text-[11px] font-bold text-amber-600 dark:text-amber-400">
                      {g.coinPrice} koin
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="ios-grouped-card p-4 space-y-2">
              <h3 className="text-[13px] font-bold text-black dark:text-white">
                {isEn ? 'Immutable Transaction Ledger' : 'Riwayat Transaksi Ledger'}
              </h3>
              {walletTxs.length === 0 ? (
                <p className="text-xs text-[#8E8E93] py-4 text-center">
                  {isEn ? 'No transactions recorded yet.' : 'Belum ada transaksi tercatat.'}
                </p>
              ) : (
                <div className="divide-y divide-black/[0.06] dark:divide-white/[0.08]">
                  {walletTxs.map((tx) => (
                    <div key={tx.id} className="py-2.5 flex items-center justify-between gap-2 text-[12px]">
                      <div className="min-w-0">
                        <div className="font-semibold text-black dark:text-white truncate">{tx.note}</div>
                        <div className="text-[10.5px] font-mono text-[#8E8E93] truncate">{tx.txId}</div>
                      </div>
                      <div className="text-right shrink-0 font-mono font-bold">
                        {tx.coinDelta !== 0 && (
                          <div className={tx.coinDelta > 0 ? 'text-emerald-600' : 'text-rose-500'}>
                            {tx.coinDelta > 0 ? `+${tx.coinDelta}` : tx.coinDelta} koin
                          </div>
                        )}
                        {tx.diamondDelta !== 0 && (
                          <div className="text-sky-600">+{tx.diamondDelta} 💎</div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {subTab === 'rankings' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <section className="ios-grouped-card p-4 space-y-3">
              <h3 className="text-[14px] font-bold text-black dark:text-white flex items-center gap-2">
                <Trophy className="h-4 w-4 text-amber-500" /> {isEn ? 'Top Creators' : 'Kreator Teratas'}
              </h3>
              {rankings.topCreators.length === 0 ? (
                <p className="text-xs text-[#8E8E93] py-6 text-center">
                  {isEn ? 'No creator ranking data yet.' : 'Belum ada data peringkat kreator.'}
                </p>
              ) : (
                <div className="space-y-2">
                  {rankings.topCreators.map((c, idx) => (
                    <div key={c.userId} className="flex items-center gap-2.5 rounded-[11px] bg-black/[0.03] dark:bg-white/[0.04] p-2.5">
                      <span className="w-6 text-center text-xs font-bold text-[#8E8E93]">#{idx + 1}</span>
                      <Avatar name={c.displayName} avatarUrl={c.avatarUrl} seed={String(c.userId)} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-semibold text-black dark:text-white">{c.displayName}</div>
                        <div className="text-[11px] text-[#8E8E93]">{c.sessions} sesi · {formatCompactNumber(c.totalLikes)} suka</div>
                      </div>
                      <span className="text-[12px] font-bold text-amber-600 dark:text-amber-400">
                        {formatCompactNumber(c.totalGiftCoins)} koin
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="ios-grouped-card p-4 space-y-3">
              <h3 className="text-[14px] font-bold text-black dark:text-white flex items-center gap-2">
                <Gift className="h-4 w-4 text-rose-500" /> {isEn ? 'Top Supporters' : 'Supporter Teratas'}
              </h3>
              {rankings.topSupporters.length === 0 ? (
                <p className="text-xs text-[#8E8E93] py-6 text-center">
                  {isEn ? 'No supporter ranking data yet.' : 'Belum ada data supporter.'}
                </p>
              ) : (
                <div className="space-y-2">
                  {rankings.topSupporters.map((s, idx) => (
                    <div key={s.userId} className="flex items-center gap-2.5 rounded-[11px] bg-black/[0.03] dark:bg-white/[0.04] p-2.5">
                      <span className="w-6 text-center text-xs font-bold text-[#8E8E93]">#{idx + 1}</span>
                      <Avatar name={s.displayName} avatarUrl={s.avatarUrl} seed={String(s.userId)} size="sm" />
                      <div className="min-w-0 flex-1 truncate text-[13px] font-semibold text-black dark:text-white">
                        {s.displayName}
                      </div>
                      <span className="text-[12px] font-bold text-rose-500">
                        {formatCompactNumber(s.totalCoinsSent)} koin
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {subTab === 'creator' && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { label: isEn ? 'Sessions' : 'Total Sesi', value: creatorStats?.totalSessions ?? 0 },
                { label: isEn ? 'Followers' : 'Pengikut', value: creatorStats?.followers ?? 0 },
                { label: isEn ? 'Total Likes' : 'Total Suka', value: creatorStats?.totalLikes ?? 0 },
                { label: isEn ? 'Diamonds' : 'Diamond', value: creatorStats?.creatorDiamonds ?? 0 },
              ].map((card) => (
                <div key={card.label} className="ios-grouped-card p-4">
                  <div className="text-[11px] font-semibold uppercase text-[#8E8E93]">{card.label}</div>
                  <div className="mt-1 text-2xl font-bold text-black dark:text-white">
                    {formatCompactNumber(card.value)}
                  </div>
                </div>
              ))}
            </div>
            <section className="ios-grouped-card p-4 space-y-2.5">
              <h3 className="text-[13.5px] font-bold text-black dark:text-white">
                {isEn ? 'Your Recent Streams' : 'Riwayat Siaran Anda'}
              </h3>
              {creatorRecent.length === 0 ? (
                <p className="text-xs text-[#8E8E93] py-6 text-center">
                  {isEn ? 'You have not created any live sessions yet.' : 'Anda belum pernah membuat sesi live.'}
                </p>
              ) : (
                <div className="divide-y divide-black/[0.06] dark:divide-white/[0.08]">
                  {creatorRecent.map((s) => (
                    <div key={s.id} className="py-2.5 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => void openStream(s.id)}
                        className="text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <div className="truncate text-[13px] font-semibold text-black dark:text-white">{s.title}</div>
                        <div className="text-[11px] text-[#8E8E93]">
                          {s.status.toUpperCase()} · {s.totalLikes} suka · {s.totalGiftCoins} koin gift
                        </div>
                      </button>
                      {s.status === 'live' && (
                        <button
                          type="button"
                          onClick={() => void handleEndStream(s.id)}
                          className="h-7 rounded-full bg-red-500/15 px-3 text-[11px] font-semibold text-red-600 cursor-pointer shrink-0"
                        >
                          Akhiri
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {subTab === 'status' && adapter && (
          <section className="ios-grouped-card p-4 space-y-3">
            <div>
              <h2 className="text-[15px] font-bold text-black dark:text-white">
                {isEn ? 'Implementation Status Matrix' : 'Status Implementasi Fitur Live'}
              </h2>
              <p className="text-[12px] text-[#8E8E93]">
                {isEn
                  ? 'Honest status of every module in this deployment.'
                  : 'Status nyata setiap modul pada deployment saat ini (tanpa simulasi palsu).'}
              </p>
            </div>
            <div className="divide-y divide-black/[0.06] dark:divide-white/[0.08]">
              {adapter.capabilities.map((cap) => (
                <div key={cap.key} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-[13.5px] font-semibold text-black dark:text-white">
                      {isEn ? cap.labelEn : cap.labelId}
                    </div>
                    <p className="text-[11.5px] text-[#8E8E93]">
                      {isEn ? cap.detailEn : cap.detailId}
                    </p>
                  </div>
                  <span className={`shrink-0 self-start sm:self-center rounded-full px-2.5 py-1 text-[10.5px] font-bold ${statusBadgeStyle(cap.status)}`}>
                    {statusBadgeLabel(cap.status, isEn)}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Live Watch Room Modal */}
      {activeStream && (
        <div className="fixed inset-0 z-50 flex flex-col lg:flex-row bg-black text-white">
          {/* Video Stage */}
          <div className="relative flex-1 min-h-[42vh] bg-gradient-to-br from-slate-950 via-slate-900 to-rose-950 flex flex-col">
            {/* Top bar */}
            <div className="relative z-10 flex items-center justify-between gap-2 p-3 sm:p-4 bg-gradient-to-b from-black/75 to-transparent">
              <div className="flex items-center gap-2.5 min-w-0">
                <Avatar
                  name={activeStream.host.displayName}
                  avatarUrl={activeStream.host.avatarUrl}
                  seed={activeStream.host.uid}
                  size="sm"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-[13.5px] font-bold">{activeStream.host.displayName}</span>
                    {!activeStream.isHost && (
                      <button
                        type="button"
                        onClick={() => void handleToggleFollow(activeStream.hostId)}
                        className={`inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-[10.5px] font-bold cursor-pointer ${
                          activeStream.isFollowingHost ? 'bg-white/20 text-white' : 'bg-rose-500 text-white'
                        }`}
                      >
                        {activeStream.isFollowingHost ? <UserCheck className="h-3 w-3" /> : <UserPlus className="h-3 w-3" />}
                        {activeStream.isFollowingHost ? (isEn ? 'Following' : 'Diikuti') : isEn ? 'Follow' : 'Ikuti'}
                      </button>
                    )}
                  </div>
                  <div className="text-[11px] text-white/75 truncate">{activeStream.title}</div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="inline-flex items-center gap-1 rounded-full bg-black/50 px-2.5 py-1 text-[11px] font-semibold">
                  <Eye className="h-3 w-3" /> {activeStream.viewerCount}
                </span>
                <button
                  type="button"
                  onClick={() => setReportOpen(true)}
                  aria-label="Laporkan siaran"
                  className="rounded-full bg-black/50 p-2 hover:bg-white/20 cursor-pointer"
                >
                  <Flag className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(`${window.location.origin}/?live=${activeStream.id}`).catch(() => {});
                    notify(isEn ? 'Stream link copied!' : 'Tautan siaran disalin!');
                  }}
                  aria-label="Bagikan"
                  className="rounded-full bg-black/50 p-2 hover:bg-white/20 cursor-pointer"
                >
                  <Share2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={closeActiveStream}
                  aria-label="Tutup"
                  className="rounded-full bg-black/50 p-2 hover:bg-white/20 cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Active PK Battle bar */}
            {activeBattle && (
              <div className="relative z-10 mx-4 rounded-[12px] bg-black/65 backdrop-blur-md p-2.5 border border-white/15 space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-bold">
                  <span className="text-rose-400">HOST {activeBattle.hostScore}</span>
                  <span className="inline-flex items-center gap-1 text-amber-300">
                    <Swords className="h-3.5 w-3.5" /> PK · {formatCountdownSec(battleRemaining)}
                  </span>
                  <span className="text-sky-400">{activeBattle.challengerScore} LAWAN</span>
                </div>
                <div className="h-2 w-full rounded-full overflow-hidden flex bg-white/15">
                  <div className="bg-rose-500 transition-all" style={{ width: `${battleSplit.hostPct}%` }} />
                  <div className="bg-sky-500 transition-all" style={{ width: `${battleSplit.challengerPct}%` }} />
                </div>
              </div>
            )}

            {/* Playback area */}
            <div className="flex-1 flex items-center justify-center p-4">
              {activeStream.playbackUrl ? (
                <video
                  src={activeStream.playbackUrl}
                  controls
                  autoPlay
                  playsInline
                  className="max-h-full max-w-full rounded-[14px] border border-white/10"
                />
              ) : (
                <div className="max-w-sm text-center space-y-2.5 p-6 rounded-[20px] bg-white/5 border border-white/10">
                  <Radio className="h-10 w-10 mx-auto text-rose-400 animate-pulse" />
                  <div className="text-[14px] font-bold">
                    {activeStream.status === 'live'
                      ? isEn ? 'Live Session Active (Chat & Gifts Ready)' : 'Sesi Live Aktif (Chat & Gift Real-Time)'
                      : activeStream.status === 'scheduled'
                        ? isEn ? 'Scheduled Broadcast' : 'Siaran Terjadwal'
                        : isEn ? 'Stream Ended' : 'Siaran Telah Berakhir'}
                  </div>
                  <p className="text-[11.5px] text-white/70 leading-relaxed">
                    {isEn
                      ? 'No external RTMP/HLS playback URL is attached yet. Real-time chat, likes, gifts, and PK battle are live via WebSocket.'
                      : 'Belum ada URL playback RTMP/HLS eksternal yang terhubung. Live chat, suka, gift, dan PK battle berjalan real-time melalui WebSocket.'}
                  </p>
                </div>
              )}
            </div>

            {giftBanner && (
              <div className="absolute left-4 bottom-16 z-20 inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-amber-500 to-rose-500 px-4 py-2 text-xs font-bold shadow-lg animate-bounce">
                <span className="text-lg">{giftBanner.emoji}</span>
                <span>
                  {giftBanner.sender} mengirim {giftBanner.name}!
                </span>
              </div>
            )}

            {/* Host / Bottom action controls */}
            <div className="relative z-10 flex items-center justify-between gap-2 px-4 py-3 bg-gradient-to-t from-black/85 to-transparent">
              <div className="flex items-center gap-2 flex-wrap">
                {activeStream.isHost && activeStream.status === 'live' && (
                  <>
                    {!activeBattle ? (
                      <button
                        type="button"
                        onClick={() => void handleStartBattle()}
                        className="inline-flex h-8 items-center gap-1 rounded-full bg-amber-500/90 px-3 text-[11.5px] font-bold text-white cursor-pointer"
                      >
                        <Swords className="h-3.5 w-3.5" /> PK Battle
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handleEndBattle()}
                        className="inline-flex h-8 items-center gap-1 rounded-full bg-white/20 px-3 text-[11.5px] font-bold text-white cursor-pointer"
                      >
                        Akhiri PK
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleEndStream(activeStream.id)}
                      className="inline-flex h-8 items-center gap-1 rounded-full bg-red-600 px-3 text-[11.5px] font-bold text-white cursor-pointer"
                    >
                      <Square className="h-3 w-3 fill-current" /> Akhiri Live
                    </button>
                  </>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleLike()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-rose-500/25 hover:bg-rose-500/40 px-3.5 text-[12px] font-bold text-rose-200 cursor-pointer"
                >
                  <Heart className="h-4 w-4 fill-rose-500 text-rose-500" />
                  {formatCompactNumber(activeStream.totalLikes)}
                </button>
                {!activeStream.isHost && (
                  <button
                    type="button"
                    onClick={() => setGiftDrawerOpen((v) => !v)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-amber-500 px-3.5 text-[12px] font-bold text-white cursor-pointer"
                  >
                    <Gift className="h-4 w-4" /> Gift
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Right Live Chat panel */}
          <aside className="w-full lg:w-[360px] h-[48vh] lg:h-full bg-[#111214] border-t lg:border-t-0 lg:border-l border-white/10 flex flex-col">
            <div className="px-3.5 py-2.5 border-b border-white/10 flex items-center justify-between text-xs font-semibold">
              <span className="flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5 text-rose-400" /> Live Chat
              </span>
              <span className="text-[10.5px] text-white/60">
                {activeStream.followersOnlyChat ? 'Khusus Pengikut' : activeStream.slowModeSec > 0 ? `Slow ${activeStream.slowModeSec}d` : 'Terbuka'}
              </span>
            </div>

            {pinnedBody && (
              <div className="mx-3 mt-2 rounded-[10px] bg-amber-500/15 border border-amber-500/30 px-2.5 py-1.5 text-[11px] text-amber-200 flex items-center gap-1.5">
                <Pin className="h-3 w-3 shrink-0" />
                <span className="truncate">{pinnedBody}</span>
              </div>
            )}

            <div ref={chatScrollRef} className="flex-1 overflow-y-auto chat-scrollbar p-3 space-y-2">
              {activeMessages.length === 0 ? (
                <p className="text-center text-xs text-white/40 py-6">
                  {isEn ? 'Say hello in live chat!' : 'Jadilah yang pertama menyapa di live chat!'}
                </p>
              ) : (
                activeMessages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`group rounded-[10px] px-2.5 py-1.5 text-[12px] flex items-start justify-between gap-2 ${
                      msg.msgType === 'gift' ? 'bg-amber-500/15 border border-amber-500/25' : 'bg-white/[0.04]'
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="font-bold text-rose-300 mr-1.5">{msg.senderName}</span>
                      <span className="text-white/90 break-words">{msg.body}</span>
                    </div>
                    {activeStream.canModerate && msg.msgType === 'chat' && (
                      <div className="hidden group-hover:flex items-center gap-1 shrink-0">
                        {activeStream.isHost && (
                          <button
                            type="button"
                            onClick={() => void authFetch(`/api/live/streams/${activeStream.id}/chat/${msg.id}/pin`, { method: 'POST' })}
                            className="p-0.5 text-white/60 hover:text-amber-300 cursor-pointer"
                            title="Sematkan"
                          >
                            <Pin className="h-3 w-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void authFetch(`/api/live/streams/${activeStream.id}/chat/${msg.id}`, { method: 'DELETE' })}
                          className="p-0.5 text-white/60 hover:text-red-400 cursor-pointer"
                          title="Hapus"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            {giftDrawerOpen && (
              <div className="border-t border-white/10 bg-[#18191D] p-3 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-amber-400">
                    <Coins className="h-3 w-3 inline mr-1" />
                    Saldo: {wallet.coinBalance} koin
                  </span>
                  <button type="button" onClick={() => setGiftDrawerOpen(false)} className="text-white/60 cursor-pointer">
                    Tutup
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {gifts.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      disabled={sendingGift}
                      onClick={() => void handleSendGift(g)}
                      className="rounded-[10px] bg-white/[0.06] hover:bg-white/[0.12] p-2 text-center cursor-pointer disabled:opacity-50"
                    >
                      <div className="text-xl">{g.emoji}</div>
                      <div className="text-[10.5px] font-semibold truncate">{g.name}</div>
                      <div className="text-[10px] text-amber-400 font-bold">{g.coinPrice}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <form onSubmit={handleSendChat} className="p-2.5 border-t border-white/10 flex items-center gap-2">
              <input
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                maxLength={260}
                placeholder={isEn ? 'Send a comment...' : 'Tulis komentar live...'}
                className="flex-1 h-9 rounded-full bg-white/10 px-3.5 text-[12.5px] text-white placeholder:text-white/45 outline-none min-w-0"
              />
              <button
                type="submit"
                disabled={sendingChat || !chatInput.trim()}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-rose-500 text-white disabled:opacity-40 cursor-pointer shrink-0"
              >
                <SendHorizontal className="h-4 w-4" />
              </button>
            </form>
          </aside>

          {/* Report Modal */}
          {reportOpen && (
            <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4">
              <form
                onSubmit={handleSubmitReport}
                className="w-full max-w-sm rounded-[20px] bg-[#1C1C1E] border border-white/15 p-5 space-y-3 text-white"
              >
                <h3 className="text-[15px] font-bold flex items-center gap-2">
                  <Shield className="h-4 w-4 text-rose-400" /> Laporkan Siaran
                </h3>
                <select
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                  className="w-full h-10 rounded-[10px] bg-white/10 px-3 text-xs outline-none"
                >
                  <option value="Konten tidak pantas">Konten tidak pantas</option>
                  <option value="Spam atau penipuan">Spam atau penipuan</option>
                  <option value="Pelecehan atau ujaran kebencian">Pelecehan atau ujaran kebencian</option>
                  <option value="Pelanggaran hak cipta">Pelanggaran hak cipta</option>
                </select>
                <textarea
                  rows={2}
                  value={reportNote}
                  onChange={(e) => setReportNote(e.target.value)}
                  placeholder="Catatan tambahan (opsional)..."
                  className="w-full rounded-[10px] bg-white/10 p-2.5 text-xs outline-none resize-none"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setReportOpen(false)}
                    className="h-9 rounded-full bg-white/10 px-4 text-xs font-semibold cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="h-9 rounded-full bg-rose-500 px-4 text-xs font-bold text-white cursor-pointer"
                  >
                    Kirim Laporan
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {toast && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[70] inline-flex items-center gap-1.5 rounded-full bg-black/85 text-white px-4 py-2 text-xs font-semibold shadow-lg">
          <Check className="h-3.5 w-3.5 text-emerald-400" />
          {toast}
        </div>
      )}
    </div>
  );
}
