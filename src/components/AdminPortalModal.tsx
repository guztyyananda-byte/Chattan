import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  BadgeCheck,
  Ban,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  MapPin,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { getActiveAuthToken, signInWithGoogle } from '../lib/firebase';
import { useLanguage } from '../contexts/LanguageContext';
import {
  filterAdminUsers,
  formatAdminLastSeen,
  type AdminAnalyticsDTO,
  type AdminAnalyticsRangeDays,
  type AdminOverviewStats,
  type AdminUserDTO,
  type AdminUserDetailDTO,
  type AdminUserFilter,
  type AdminUserRole,
} from '../utils/adminLogic';
import { AdminAnalyticsSection } from './AdminAnalyticsSection';
import { AdminLiveSection } from './AdminLiveSection';
import { AdminReportsSection } from './AdminReportsSection';
import { AdminSecuritySection } from './AdminSecuritySection';
import { AdminSupportSection } from './AdminSupportSection';
import { Avatar } from './Avatar';
import { validateNewAdminPin } from '../utils/adminPin';

interface AdminPortalModalProps {
  open: boolean;
  onClose: () => void;
}

const EMPTY_STATS: AdminOverviewStats = {
  totalUsers: 0,
  onlineUsers: 0,
  adminUsers: 0,
  suspendedUsers: 0,
  totalRooms: 0,
  totalMessages: 0,
};

export function AdminPortalModal({ open, onClose }: AdminPortalModalProps) {
  const { language } = useLanguage();
  const isEn = language === 'en';

  // Admin session token held strictly in React JS memory (never stored in localStorage/sessionStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminUsername, setAdminUsername] = useState<string>('admin');

  // Auth screen state (PIN default + optional Google Admin SSO)
  const [authMode, setAuthMode] = useState<'pin' | 'sso'>('pin');
  const [pinStatus, setPinStatus] = useState<{
    configured: boolean;
    needsSetup: boolean;
    envOverride: boolean;
    updatedAt: string | null;
  } | null>(null);
  const [pinInput, setPinInput] = useState('');
  const [pinConfirmInput, setPinConfirmInput] = useState('');
  const [showPinInput, setShowPinInput] = useState(false);

  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [shakeKey, setShakeKey] = useState(0);
  const [unlocking, setUnlocking] = useState(false);
  const [hasSignedInAccount, setHasSignedInAccount] = useState(false);
  const [checkingAccount, setCheckingAccount] = useState(false);
  const unlockTimerRef = useRef<number | null>(null);

  // Dashboard state
  const [stats, setStats] = useState<AdminOverviewStats>(EMPTY_STATS);
  const [users, setUsers] = useState<AdminUserDTO[]>([]);
  const [analytics, setAnalytics] = useState<AdminAnalyticsDTO | null>(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  const [analyticsRange, setAnalyticsRange] = useState<AdminAnalyticsRangeDays>(7);
  const [loadingList, setLoadingList] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<AdminUserFilter>('all');
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Modals: Edit / Create / Detail / Delete
  const [editingUser, setEditingUser] = useState<AdminUserDTO | null>(null);
  const [creatingOpen, setCreatingOpen] = useState(false);
  const [detailUser, setDetailUser] = useState<AdminUserDetailDTO | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [deletingUser, setDeletingUser] = useState<AdminUserDTO | null>(null);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  // Edit / Create form fields
  const [fDisplayName, setFDisplayName] = useState('');
  const [fUsername, setFUsername] = useState('');
  const [fEmail, setFEmail] = useState('');
  const [fPhone, setFPhone] = useState('');
  const [fAbout, setFAbout] = useState('');
  const [fAvatarUrl, setFAvatarUrl] = useState('');
  const [fRole, setFRole] = useState<AdminUserRole>('user');
  const [fVerified, setFVerified] = useState(false);
  const [fSuspended, setFSuspended] = useState(false);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (unlockTimerRef.current) window.clearTimeout(unlockTimerRef.current);
    };
  }, []);

  const loadOverview = useCallback(
    async (token: string, silent = false) => {
      if (silent) setRefreshing(true);
      else setLoadingList(true);
      try {
        const res = await fetch('/api/admin/overview', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = (await res.json()) as {
          adminUsername?: string;
          stats?: AdminOverviewStats;
          users?: AdminUserDTO[];
          error?: string;
        };
        if (res.status === 401 || res.status === 403) {
          setAdminToken(null);
          setAuthError(
            data.error ||
              (isEn ? 'Admin session expired. Please sign in again.' : 'Sesi admin berakhir. Silakan masuk kembali.'),
          );
          return;
        }
        if (!res.ok) {
          showToast(data.error || (isEn ? 'Failed to load users.' : 'Gagal memuat data pengguna.'));
          return;
        }
        if (data.adminUsername) setAdminUsername(data.adminUsername);
        if (data.stats) setStats(data.stats);
        if (Array.isArray(data.users)) setUsers(data.users);
      } catch {
        if (!silent) {
          showToast(isEn ? 'Connection error while loading users.' : 'Koneksi bermasalah saat memuat pengguna.');
        }
      } finally {
        setLoadingList(false);
        setRefreshing(false);
      }
    },
    [isEn, showToast],
  );

  const loadAnalytics = useCallback(
    async (token: string, days: AdminAnalyticsRangeDays, silent = false) => {
      if (!silent) setAnalyticsLoading(true);
      try {
        const res = await fetch(`/api/admin/analytics?days=${days}&lang=${language}`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = (await res.json()) as AdminAnalyticsDTO;
        setAnalytics(data);
      } catch {
        // Ignore transient analytics fetch error on background tick
      } finally {
        setAnalyticsLoading(false);
      }
    },
    [language],
  );

  // Check PIN status and whether an account session already exists when modal opens
  useEffect(() => {
    if (!open) return;
    let active = true;
    setAuthError(null);
    if (!adminToken) {
      setCheckingAccount(true);
      const loadStatus = fetch('/api/admin/pin/status')
        .then(async (res) => {
          if (!res.ok) return null;
          return (await res.json()) as {
            configured: boolean;
            needsSetup: boolean;
            envOverride: boolean;
            updatedAt: string | null;
          };
        })
        .catch(() => null);
      const loadAuth = getActiveAuthToken().catch(() => null);

      void Promise.all([loadStatus, loadAuth])
        .then(([statusData, tok]) => {
          if (!active) return;
          if (statusData) setPinStatus(statusData);
          setHasSignedInAccount(Boolean(tok));
        })
        .finally(() => {
          if (active) setCheckingAccount(false);
        });
    } else {
      void loadOverview(adminToken);
      void loadAnalytics(adminToken, analyticsRange);
    }
    return () => {
      active = false;
    };
  }, [open, adminToken, analyticsRange, loadOverview, loadAnalytics]);

  // Live auto-refresh every 6s while dashboard is open so online status & analytics stay real-time
  useEffect(() => {
    if (!open || !adminToken) return;
    const id = window.setInterval(() => {
      void loadOverview(adminToken, true);
      void loadAnalytics(adminToken, analyticsRange, true);
    }, 6000);
    return () => window.clearInterval(id);
  }, [open, adminToken, analyticsRange, loadOverview, loadAnalytics]);

  const completeAnimatedUnlock = (nextToken: string, nextUsername: string, toastText: string) => {
    setUnlocking(true);
    setAuthError(null);
    if (unlockTimerRef.current) window.clearTimeout(unlockTimerRef.current);
    unlockTimerRef.current = window.setTimeout(() => {
      setAdminToken(nextToken);
      setAdminUsername(nextUsername);
      setUnlocking(false);
      showToast(toastText);
    }, 650);
  };

  const exchangeAdminSso = async (bearerToken: string) => {
    const res = await fetch('/api/admin/sso-login', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${bearerToken}`,
      },
    });
    const data = (await res.json().catch(() => null)) as {
      token?: string;
      admin?: { username: string; source: 'sso' };
      error?: string;
    } | null;
    if (!res.ok || !data?.token) {
      throw new Error(
        data?.error ||
          (isEn
            ? 'This account does not have Admin access.'
            : 'Akun ini belum memiliki izin Admin.'),
      );
    }
    return {
      token: data.token,
      username: data.admin?.username || 'admin',
    };
  };

  const handleAdminPinSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (unlocking || authBusy) return;
    setAuthError(null);

    const isSetup = Boolean(pinStatus?.needsSetup && !pinStatus?.envOverride);
    if (isSetup) {
      const checked = validateNewAdminPin(pinInput, pinConfirmInput, isEn);
      if (!checked.ok) {
        setShakeKey((k) => k + 1);
        setAuthError(checked.error);
        return;
      }
      setAuthBusy(true);
      try {
        const res = await fetch('/api/admin/pin/setup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin: checked.pin, confirmPin: pinConfirmInput.trim() }),
        });
        const data = (await res.json().catch(() => null)) as {
          token?: string;
          admin?: { username: string };
          error?: string;
        } | null;
        if (!res.ok || !data?.token) {
          setShakeKey((k) => k + 1);
          setAuthError(data?.error || (isEn ? 'Failed to set initial PIN.' : 'Gagal menyimpan PIN pertama.'));
          return;
        }
        setPinInput('');
        setPinConfirmInput('');
        setPinStatus({ configured: true, needsSetup: false, envOverride: false, updatedAt: new Date().toISOString() });
        completeAnimatedUnlock(
          data.token,
          data.admin?.username || 'admin',
          isEn ? 'Initial Admin PIN saved securely!' : 'PIN Admin pertama berhasil dibuat & diamankan!',
        );
      } catch {
        setShakeKey((k) => k + 1);
        setAuthError(isEn ? 'Connection error.' : 'Gagal terhubung ke server.');
      } finally {
        setAuthBusy(false);
      }
      return;
    }

    const cleanPin = pinInput.trim();
    if (!cleanPin) {
      setShakeKey((k) => k + 1);
      setAuthError(isEn ? 'Enter your Admin PIN.' : 'Masukkan PIN Admin Anda.');
      return;
    }

    setAuthBusy(true);
    try {
      const res = await fetch('/api/admin/pin-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: cleanPin }),
      });
      const data = (await res.json().catch(() => null)) as {
        token?: string;
        admin?: { username: string };
        needsSetup?: boolean;
        error?: string;
      } | null;

      if (data?.needsSetup) {
        setPinStatus({ configured: false, needsSetup: true, envOverride: false, updatedAt: null });
      }

      if (!res.ok || !data?.token) {
        setShakeKey((k) => k + 1);
        setAuthError(data?.error || (isEn ? 'Invalid Admin PIN.' : 'PIN Admin salah.'));
        return;
      }

      setPinInput('');
      completeAnimatedUnlock(
        data.token,
        data.admin?.username || 'admin',
        isEn ? 'Admin Panel unlocked!' : 'Panel Admin berhasil dibuka!',
      );
    } catch {
      setShakeKey((k) => k + 1);
      setAuthError(isEn ? 'Connection error.' : 'Gagal terhubung ke server.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleAdminSsoUnlock = async (forceGooglePopup = false) => {
    if (unlocking || authBusy) return;
    setAuthError(null);
    setAuthBusy(true);
    try {
      let bearer = forceGooglePopup ? null : await getActiveAuthToken();
      if (!bearer) {
        const cred = await signInWithGoogle();
        bearer = await cred.user.getIdToken();
        setHasSignedInAccount(true);
      }

      const sso = await exchangeAdminSso(bearer);
      completeAnimatedUnlock(
        sso.token,
        sso.username,
        isEn ? 'Admin Panel unlocked!' : 'Panel Admin berhasil dibuka!',
      );
    } catch (err: unknown) {
      setShakeKey((k) => k + 1);
      const code =
        typeof err === 'object' && err && 'code' in err
          ? String((err as { code: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user') {
        setAuthError(isEn ? 'Google sign-in popup closed.' : 'Jendela login Google ditutup.');
      } else if (code === 'auth/popup-blocked') {
        setAuthError(
          isEn
            ? 'Popup blocked by browser. Please allow popups.'
            : 'Popup diblokir browser. Izinkan popup untuk situs ini.',
        );
      } else {
        setAuthError(
          err instanceof Error
            ? err.message
            : isEn
              ? 'Failed to unlock Admin Panel.'
              : 'Gagal membuka Panel Admin.',
        );
      }
    } finally {
      setAuthBusy(false);
    }
  };

  const openEditModal = (u: AdminUserDTO) => {
    setModalError(null);
    setCreatingOpen(false);
    setDetailUser(null);
    setEditingUser(u);
    setFDisplayName(u.displayName);
    setFUsername(u.username || '');
    setFEmail(u.email || '');
    setFPhone(u.phoneNumber || '');
    setFAbout(u.about || '');
    setFAvatarUrl(u.avatarUrl || '');
    setFRole(u.role);
    setFVerified(u.isVerified);
    setFSuspended(u.isSuspended);
  };

  const openCreateModal = () => {
    setModalError(null);
    setEditingUser(null);
    setDetailUser(null);
    setCreatingOpen(true);
    setFDisplayName('');
    setFUsername('');
    setFEmail('');
    setFPhone('');
    setFAbout('Hai! Saya menggunakan Obrol.');
    setFAvatarUrl('');
    setFRole('user');
    setFVerified(false);
    setFSuspended(false);
  };

  const openDetailModal = async (u: AdminUserDTO) => {
    if (!adminToken) return;
    setDetailLoading(true);
    setEditingUser(null);
    setCreatingOpen(false);
    setDetailUser({
      user: u,
      rooms: [],
      sessions: [],
      location: null,
    });
    try {
      const res = await fetch(`/api/admin/users/${u.id}/details`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.ok) {
        const data = (await res.json()) as AdminUserDetailDTO;
        setDetailUser(data);
      }
    } finally {
      setDetailLoading(false);
    }
  };

  const handleSaveUser = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setModalError(null);
    if (!fDisplayName.trim()) {
      setModalError(isEn ? 'Display name is required.' : 'Nama tampilan wajib diisi.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        displayName: fDisplayName.trim(),
        username: fUsername.trim() || null,
        email: fEmail.trim() || null,
        phoneNumber: fPhone.trim() || null,
        about: fAbout.trim(),
        avatarUrl: fAvatarUrl.trim() || null,
        role: fRole,
        isVerified: fVerified,
        isSuspended: fSuspended,
      };

      const isCreate = creatingOpen;
      const url = isCreate ? '/api/admin/users' : `/api/admin/users/${editingUser!.id}`;
      const res = await fetch(url, {
        method: isCreate ? 'POST' : 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { user?: AdminUserDTO; error?: string };
      if (!res.ok || !data.user) {
        setModalError(data.error || (isEn ? 'Failed to save account.' : 'Gagal menyimpan akun.'));
        return;
      }

      if (isCreate) {
        setCreatingOpen(false);
        showToast(isEn ? `Created account #${data.user.id}.` : `Akun #${data.user.id} berhasil dibuat.`);
      } else {
        setEditingUser(null);
        showToast(isEn ? `Saved changes for #${data.user.id}.` : `Perubahan akun #${data.user.id} disimpan.`);
      }
      await loadOverview(adminToken, true);
    } catch {
      setModalError(isEn ? 'Connection error.' : 'Gagal terhubung ke server.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!adminToken || !deletingUser) return;
    setSaving(true);
    try {
      const res = await fetch(`/api/admin/users/${deletingUser.id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok) {
        showToast(data.error || (isEn ? 'Failed to delete account.' : 'Gagal menghapus akun.'));
        return;
      }
      const deletedId = deletingUser.id;
      setDeletingUser(null);
      setDetailUser(null);
      showToast(isEn ? `Deleted account #${deletedId}.` : `Akun #${deletedId} berhasil dihapus.`);
      await loadOverview(adminToken, true);
    } catch {
      showToast(isEn ? 'Connection error.' : 'Gagal terhubung ke server.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyId = async (id: number) => {
    try {
      await navigator.clipboard.writeText(String(id));
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // clipboard blocked
    }
  };

  const filteredUsers = useMemo(
    () => filterAdminUsers(users, searchQuery, filter),
    [users, searchQuery, filter],
  );

  if (!open) return null;

  const filterTabs: Array<{ key: AdminUserFilter; label: string; count: number }> = [
    { key: 'all', label: isEn ? 'All' : 'Semua', count: stats.totalUsers },
    { key: 'online', label: 'Online', count: stats.onlineUsers },
    { key: 'offline', label: 'Offline', count: Math.max(0, stats.totalUsers - stats.onlineUsers) },
    { key: 'admin', label: 'Admin', count: stats.adminUsers },
    { key: 'suspended', label: isEn ? 'Suspended' : 'Tangguh', count: stats.suspendedUsers },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-md p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={isEn ? 'Admin Portal' : 'Panel Admin'}
    >
      <div className="relative flex h-dvh sm:h-[90vh] w-full max-w-5xl flex-col overflow-hidden sm:rounded-[26px] bg-[#F2F2F7] dark:bg-black border border-black/[0.08] dark:border-white/[0.12] shadow-2xl">
        {/* Top bar */}
        <header className="ios-glass flex items-center justify-between gap-2 sm:gap-3 px-3.5 sm:px-6 py-3 sm:py-3.5 border-b border-black/[0.08] dark:border-white/[0.12] shrink-0">
          <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
            <span className="inline-flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 items-center justify-center rounded-[10px] sm:rounded-[11px] ios-accent-bg text-white shadow-xs">
              <ShieldCheck className="h-4.5 w-4.5 sm:h-5 sm:w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="text-[15px] sm:text-[16px] font-bold tracking-tight text-black dark:text-white truncate">
                {isEn ? 'Admin Panel' : 'Panel Admin'}
              </h2>
              <p className="text-[11px] sm:text-[11.5px] text-[#6D6D72] dark:text-[#AEAEB2] truncate">
                {adminToken ? (
                  <>
                    <span className="hidden sm:inline">{isEn ? 'Signed in as ' : 'Masuk sebagai '}</span>@{adminUsername}
                  </>
                ) : isEn ? (
                  'Manage users, IDs, live online status & roles'
                ) : (
                  'Kelola pengguna, ID akun, status online & peran'
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {adminToken && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    void loadOverview(adminToken, true);
                    void loadAnalytics(adminToken, analyticsRange, true);
                  }}
                  title={isEn ? 'Refresh' : 'Segarkan'}
                  aria-label={isEn ? 'Refresh users' : 'Segarkan daftar pengguna'}
                  className="inline-flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full bg-black/[0.05] dark:bg-white/[0.08] text-black dark:text-white hover:bg-black/[0.1] dark:hover:bg-white/[0.14] transition-colors cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 sm:h-4 sm:w-4 ${refreshing ? 'animate-spin' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={openCreateModal}
                  aria-label={isEn ? 'Add User' : 'Akun Baru'}
                  className="inline-flex h-8 w-8 sm:h-9 sm:w-auto items-center justify-center gap-1.5 rounded-full ios-accent-bg sm:px-3 text-[12.5px] font-semibold text-white active:scale-95 transition-all cursor-pointer shadow-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{isEn ? 'Add User' : 'Akun Baru'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAdminToken(null);
                    setUsers([]);
                    setStats(EMPTY_STATS);
                    setAuthError(null);
                  }}
                  title={isEn ? 'Lock' : 'Keluar'}
                  aria-label={isEn ? 'Lock admin panel' : 'Keluar panel admin'}
                  className="inline-flex h-8 w-8 sm:h-9 sm:w-auto items-center justify-center gap-1 rounded-full bg-red-500/10 sm:px-3 text-[12px] font-semibold text-red-600 dark:text-red-400 hover:bg-red-500/15 transition-colors cursor-pointer"
                >
                  <Lock className="h-3.5 w-3.5 sm:hidden" />
                  <span className="hidden sm:inline">{isEn ? 'Lock' : 'Keluar'}</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={isEn ? 'Close admin panel' : 'Tutup panel admin'}
              className="inline-flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full bg-black/[0.06] dark:bg-white/[0.1] text-black dark:text-white hover:bg-black/[0.12] dark:hover:bg-white/[0.16] transition-colors cursor-pointer"
            >
              <X className="h-4 w-4 sm:h-4.5 sm:w-4.5" />
            </button>
          </div>
        </header>

        {/* Body */}
        {!adminToken ? (
          <div className="relative flex-1 overflow-y-auto flex items-center justify-center p-5">
            {/* Soft drifting ambient aurora orbs */}
            <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
              <div className="animate-admin-orb absolute -top-20 -left-16 h-64 w-64 rounded-full bg-[#007AFF]/20 dark:bg-[#0A84FF]/22 blur-3xl" />
              <div className="animate-admin-orb-alt absolute -bottom-24 -right-12 h-72 w-72 rounded-full bg-violet-500/18 dark:bg-indigo-500/20 blur-3xl" />
              <div className="animate-admin-orb absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 h-52 w-52 rounded-full bg-emerald-400/12 dark:bg-emerald-500/10 blur-3xl" />
            </div>

            <div className="relative z-10 w-full max-w-md animate-admin-card-in">
              <div
                key={shakeKey > 0 ? `shake-${shakeKey}` : 'lock-card'}
                className={`w-full rounded-[24px] bg-white/85 dark:bg-[#1C1C1E]/85 backdrop-blur-2xl border p-6 sm:p-8 shadow-[0_20px_60px_-20px_rgba(0,0,0,0.22)] transition-colors ${
                  unlocking
                    ? 'border-emerald-400/60 dark:border-emerald-400/50 animate-admin-unlock-pop'
                    : authError
                      ? 'border-red-400/60 dark:border-red-500/50 animate-admin-shake'
                      : 'border-white/70 dark:border-white/[0.12]'
                }`}
              >
              {checkingAccount ? (
                <div className="py-12 flex flex-col items-center gap-3 text-[#6D6D72] dark:text-[#AEAEB2]">
                  <Loader2 className="h-6 w-6 animate-spin ios-accent-text" />
                  <span className="text-sm">{isEn ? 'Checking admin access...' : 'Memeriksa akses admin...'}</span>
                </div>
              ) : (
                <>
                  <div className="flex flex-col items-center text-center mb-5">
                    {/* Animated badge with expanding halo ring & sparkle burst on unlock */}
                    <div className="relative mb-4 flex items-center justify-center">
                      {!unlocking ? (
                        <>
                          <span
                            className="animate-admin-ring-pulse absolute h-16 w-16 rounded-[20px] border-2 border-[#007AFF]/50 dark:border-[#0A84FF]/55"
                            aria-hidden="true"
                          />
                          <span className="animate-admin-shield-float relative inline-flex h-15 w-15 items-center justify-center rounded-[19px] bg-gradient-to-br from-emerald-500 via-teal-500 to-sky-600 text-white shadow-[0_12px_28px_-8px_rgba(13,148,136,0.65)]">
                            <ShieldCheck className="h-7.5 w-7.5" />
                          </span>
                        </>
                      ) : (
                        <>
                          {/* 8 radial sparkle dots bursting outward */}
                          {['bg-emerald-400', 'bg-[#007AFF]', 'bg-amber-400', 'bg-violet-400', 'bg-emerald-300', 'bg-sky-400', 'bg-pink-400', 'bg-teal-400'].map(
                            (color, idx) => (
                              <span
                                key={idx}
                                aria-hidden="true"
                                className={`pointer-events-none absolute h-2.5 w-2.5 ${
                                  idx === 0
                                    ? 'rotate-0'
                                    : idx === 1
                                      ? 'rotate-45'
                                      : idx === 2
                                        ? 'rotate-90'
                                        : idx === 3
                                          ? 'rotate-[135deg]'
                                          : idx === 4
                                            ? 'rotate-180'
                                            : idx === 5
                                              ? 'rotate-[225deg]'
                                              : idx === 6
                                                ? 'rotate-[270deg]'
                                                : 'rotate-[315deg]'
                                }`}
                              >
                                <span
                                  className={`animate-admin-sparkle block h-2.5 w-2.5 rounded-full ${color} shadow-sm`}
                                />
                              </span>
                            ),
                          )}
                          <span className="animate-admin-unlock-pop relative inline-flex h-15 w-15 items-center justify-center rounded-[19px] bg-gradient-to-br from-emerald-400 to-emerald-600 text-white shadow-[0_14px_30px_-8px_rgba(52,199,89,0.75)]">
                            <BadgeCheck className="h-8 w-8" />
                          </span>
                        </>
                      )}
                    </div>

                    <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-[#007AFF]/12 to-violet-500/12 dark:from-[#0A84FF]/22 dark:to-violet-500/22 border border-[#007AFF]/15 dark:border-[#0A84FF]/25 px-3 py-1 text-[10.5px] font-bold uppercase tracking-[0.06em] text-[#007AFF] dark:text-[#60A5FA] mb-2.5">
                      <Sparkles className="h-3 w-3" />
                      {unlocking
                        ? isEn
                          ? 'Verified'
                          : 'Terverifikasi'
                        : isEn
                          ? 'Admin Account'
                          : 'Akun Admin'}
                    </span>

                    <h3 className="text-[20px] sm:text-[21px] font-extrabold tracking-tight text-black dark:text-white leading-snug">
                      {unlocking
                        ? isEn
                          ? 'Access Granted!'
                          : 'Akses Terbuka!'
                        : authMode === 'pin' && pinStatus?.needsSetup
                          ? isEn
                            ? 'Set Initial Admin PIN'
                            : 'Buat PIN Admin Pertama'
                          : isEn
                            ? 'Open Admin Panel'
                            : 'Buka Panel Admin'}
                    </h3>
                    <p className="mt-1.5 text-[12px] text-[#6D6D72] dark:text-[#AEAEB2] max-w-xs leading-relaxed">
                      {unlocking
                        ? isEn
                          ? 'Opening Admin Panel & live analytics...'
                          : 'Membuka Panel Admin & grafik analitik...'
                        : authMode === 'pin'
                          ? pinStatus?.needsSetup
                            ? isEn
                              ? 'Create a 6–12 digit PIN encrypted with scrypt and stored in PostgreSQL.'
                              : 'Buat PIN 6–12 digit yang dienkripsi scrypt dan disimpan di PostgreSQL.'
                            : pinStatus?.envOverride
                              ? isEn
                                ? 'Enter your Admin passcode verified securely on the server.'
                                : 'Masukkan passcode Admin yang diverifikasi aman di server.'
                              : isEn
                                ? 'Enter your Admin PIN verified securely via PostgreSQL scrypt.'
                                : 'Masukkan PIN Admin yang diverifikasi aman dengan scrypt PostgreSQL.'
                          : isEn
                            ? 'Sign in with your verified owner Google account (also lets you reset a forgotten PIN).'
                            : 'Masuk dengan akun Google pemilik terverifikasi (juga bisa mereset PIN yang lupa).'}
                    </p>
                  </div>

                  {!unlocking && (
                    <div className="space-y-3">
                      {/* Segmented mode switcher: PIN vs Google */}
                      <div className="grid grid-cols-2 gap-1 rounded-[12px] bg-[#767680]/12 dark:bg-[#2C2C2E] p-1">
                        <button
                          type="button"
                          onClick={() => {
                            setAuthMode('pin');
                            setAuthError(null);
                          }}
                          className={`h-8 rounded-[9px] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                            authMode === 'pin'
                              ? 'bg-white dark:bg-[#636366] text-black dark:text-white shadow-xs'
                              : 'text-[#6D6D72] dark:text-[#AEAEB2]'
                          }`}
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          {isEn ? 'Admin PIN' : 'PIN Admin'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAuthMode('sso');
                            setAuthError(null);
                          }}
                          className={`h-8 rounded-[9px] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                            authMode === 'sso'
                              ? 'bg-white dark:bg-[#636366] text-black dark:text-white shadow-xs'
                              : 'text-[#6D6D72] dark:text-[#AEAEB2]'
                          }`}
                        >
                          <ShieldCheck className="h-3.5 w-3.5" />
                          {isEn ? 'Google Admin' : 'Google Admin'}
                        </button>
                      </div>

                      {authError && (
                        <div className="rounded-[12px] bg-red-500/10 border border-red-500/25 px-3.5 py-2.5 text-[12px] font-semibold text-red-700 dark:text-red-300 text-center">
                          {authError}
                        </div>
                      )}

                      {authMode === 'pin' ? (
                        <form onSubmit={(e) => void handleAdminPinSubmit(e)} className="space-y-2.5">
                          <div className="relative">
                            <input
                              type={showPinInput ? 'text' : 'password'}
                              inputMode="numeric"
                              autoComplete={pinStatus?.needsSetup ? 'new-password' : 'current-password'}
                              disabled={authBusy}
                              value={pinInput}
                              onChange={(e) =>
                                setPinInput(
                                  pinStatus?.needsSetup
                                    ? e.target.value.replace(/\D+/g, '').slice(0, 12)
                                    : e.target.value.slice(0, 64),
                                )
                              }
                              placeholder={
                                pinStatus?.needsSetup
                                  ? isEn
                                    ? 'New PIN (6–12 digits)'
                                    : 'PIN baru (6–12 digit)'
                                  : isEn
                                    ? 'Enter Admin PIN'
                                    : 'Masukkan PIN Admin'
                              }
                              className="w-full h-12 rounded-[14px] border border-black/[0.12] dark:border-white/[0.14] bg-white dark:bg-[#2C2C2E] pl-4 pr-11 text-[15px] font-mono tracking-[0.18em] placeholder:font-sans placeholder:tracking-normal placeholder:text-[13.5px] text-black dark:text-white text-center focus:outline-none focus:ring-2 focus:ring-emerald-500/40 disabled:opacity-60"
                            />
                            <button
                              type="button"
                              onClick={() => setShowPinInput((v) => !v)}
                              aria-label={showPinInput ? 'Hide PIN' : 'Show PIN'}
                              className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-[#8E8E93] hover:text-black dark:hover:text-white cursor-pointer"
                            >
                              {showPinInput ? <EyeOff className="h-4.5 w-4.5" /> : <Eye className="h-4.5 w-4.5" />}
                            </button>
                          </div>

                          {pinStatus?.needsSetup && (
                            <input
                              type={showPinInput ? 'text' : 'password'}
                              inputMode="numeric"
                              autoComplete="new-password"
                              disabled={authBusy}
                              value={pinConfirmInput}
                              onChange={(e) => setPinConfirmInput(e.target.value.replace(/\D+/g, '').slice(0, 12))}
                              placeholder={isEn ? 'Confirm new PIN' : 'Konfirmasi PIN baru'}
                              className="w-full h-12 rounded-[14px] border border-black/[0.12] dark:border-white/[0.14] bg-white dark:bg-[#2C2C2E] px-4 text-[15px] font-mono tracking-[0.18em] placeholder:font-sans placeholder:tracking-normal placeholder:text-[13.5px] text-black dark:text-white text-center focus:outline-none focus:ring-2 focus:ring-emerald-500/40 disabled:opacity-60"
                            />
                          )}

                          <button
                            type="submit"
                            disabled={authBusy}
                            className="w-full h-12 rounded-[14px] bg-gradient-to-r from-emerald-500 via-teal-600 to-sky-600 text-sm font-bold text-white flex items-center justify-center gap-2 hover:brightness-105 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-60 shadow-[0_12px_26px_-8px_rgba(13,148,136,0.65)]"
                          >
                            {authBusy ? (
                              <Loader2 className="h-4.5 w-4.5 animate-spin" />
                            ) : (
                              <KeyRound className="h-4.5 w-4.5" />
                            )}
                            <span>
                              {authBusy
                                ? isEn
                                  ? 'Verifying PIN...'
                                  : 'Memverifikasi PIN...'
                                : pinStatus?.needsSetup
                                  ? isEn
                                    ? 'Save & Unlock Admin'
                                    : 'Simpan PIN & Buka Panel'
                                  : isEn
                                    ? 'Unlock with PIN'
                                    : 'Buka dengan PIN'}
                            </span>
                          </button>

                          {!pinStatus?.needsSetup && !pinStatus?.envOverride && (
                            <p className="text-center text-[11px] text-[#8E8E93]">
                              {isEn
                                ? 'Forgot PIN? Switch to the Google Admin tab to sign in and reset it.'
                                : 'Lupa PIN? Pilih tab Google Admin di atas untuk masuk dan mengatur ulang PIN.'}
                            </p>
                          )}
                        </form>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleAdminSsoUnlock(false)}
                            disabled={authBusy}
                            className="w-full h-12 rounded-[14px] bg-gradient-to-r from-emerald-500 via-teal-600 to-sky-600 text-sm font-bold text-white flex items-center justify-center gap-2 hover:brightness-105 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-60 shadow-[0_12px_26px_-8px_rgba(13,148,136,0.65)]"
                          >
                            {authBusy ? (
                              <Loader2 className="h-4.5 w-4.5 animate-spin" />
                            ) : (
                              <ShieldCheck className="h-4.5 w-4.5" />
                            )}
                            <span>
                              {authBusy
                                ? isEn
                                  ? 'Verifying account...'
                                  : 'Memverifikasi akun...'
                                : hasSignedInAccount
                                  ? isEn
                                    ? 'Open Admin Panel'
                                    : 'Buka Panel Admin'
                                  : isEn
                                    ? 'Sign in with Admin Google'
                                    : 'Masuk dengan Google Admin'}
                            </span>
                          </button>

                          {hasSignedInAccount && (
                            <button
                              type="button"
                              onClick={() => void handleAdminSsoUnlock(true)}
                              disabled={authBusy}
                              className="w-full h-11 rounded-[13px] border border-black/[0.1] dark:border-white/[0.14] bg-black/[0.03] dark:bg-white/[0.06] text-[13px] font-semibold text-black dark:text-white flex items-center justify-center gap-2 hover:bg-black/[0.06] dark:hover:bg-white/[0.1] active:scale-[0.98] transition-all cursor-pointer disabled:opacity-60"
                            >
                              <span>
                                {isEn ? 'Switch Google Account' : 'Ganti Akun Google'}
                              </span>
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </>
              )}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-4">
            {/* Summary KPI cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3">
              <div className="ios-grouped-card px-3.5 py-3">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#6D6D72] dark:text-[#AEAEB2]">
                  <Users className="h-3.5 w-3.5 ios-accent-text" />
                  {isEn ? 'Total Users' : 'Total Akun'}
                </div>
                <div className="mt-1 text-2xl font-bold tabular-nums text-black dark:text-white">
                  {stats.totalUsers}
                </div>
              </div>

              <div className="ios-grouped-card px-3.5 py-3">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-600 dark:text-emerald-400">
                  <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                  {isEn ? 'Online Now' : 'Online Sekarang'}
                </div>
                <div className="mt-1 text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                  {stats.onlineUsers}
                </div>
              </div>

              <div className="ios-grouped-card px-3.5 py-3">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#6D6D72] dark:text-[#AEAEB2]">
                  <ShieldCheck className="h-3.5 w-3.5 text-violet-500" />
                  Admin / Mod
                </div>
                <div className="mt-1 text-2xl font-bold tabular-nums text-black dark:text-white">
                  {stats.adminUsers}
                </div>
              </div>

              <div className="ios-grouped-card px-3.5 py-3">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#6D6D72] dark:text-[#AEAEB2]">
                  <MessageSquare className="h-3.5 w-3.5 text-amber-500" />
                  {isEn ? 'Messages' : 'Total Pesan'}
                </div>
                <div className="mt-1 text-2xl font-bold tabular-nums text-black dark:text-white">
                  {stats.totalMessages}
                </div>
              </div>
            </div>

            {/* Recharts Analytics Section */}
            <AdminAnalyticsSection
              analytics={analytics}
              loading={analyticsLoading}
              rangeDays={analyticsRange}
              onRangeChange={(days) => setAnalyticsRange(days)}
              onlineNow={stats.onlineUsers}
              language={language}
            />

            {/* Incoming User Reports from Contact Profiles */}
            {adminToken && (
              <>
                <AdminSecuritySection
                  token={adminToken}
                  isEn={isEn}
                  onNotify={showToast}
                />
                <AdminLiveSection
                  adminToken={adminToken}
                  isEn={isEn}
                  onNotify={showToast}
                />
                <AdminSupportSection
                  token={adminToken}
                  isEn={isEn}
                  onNotify={showToast}
                />
                <AdminReportsSection
                  token={adminToken}
                  isEn={isEn}
                  onNotify={showToast}
                />
              </>
            )}

            {/* Search + filter bar */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#8E8E93]" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={
                    isEn
                      ? 'Search by #ID, name, email, phone, username...'
                      : 'Cari #ID akun, nama, email, telepon, username...'
                  }
                  className="w-full h-10 rounded-[12px] bg-[#E5E5EA]/80 dark:bg-[#1C1C1E] pl-9 pr-3 text-[13.5px] text-black dark:text-white placeholder:text-[#8E8E93] outline-none focus:ring-2 focus:ring-[var(--ios-accent)]/35"
                />
              </div>
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 pb-0.5">
                {filterTabs.map((tab) => {
                  const active = filter === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setFilter(tab.key)}
                      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] font-semibold transition-all cursor-pointer ${
                        active
                          ? 'ios-accent-bg text-white shadow-xs'
                          : 'bg-white dark:bg-[#1C1C1E] text-[#6D6D72] dark:text-[#AEAEB2] border border-black/[0.06] dark:border-white/[0.08]'
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span
                        className={`text-[10.5px] tabular-nums ${
                          active ? 'text-white/85' : 'text-[#8E8E93]'
                        }`}
                      >
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Users list */}
            {loadingList ? (
              <div className="py-16 flex flex-col items-center gap-3 text-[#6D6D72] dark:text-[#AEAEB2]">
                <Loader2 className="h-6 w-6 animate-spin ios-accent-text" />
                <span className="text-sm">{isEn ? 'Loading accounts...' : 'Memuat daftar akun...'}</span>
              </div>
            ) : filteredUsers.length === 0 ? (
              <div className="ios-grouped-card py-14 px-6 text-center">
                <Users className="h-8 w-8 mx-auto text-[#8E8E93] mb-2" />
                <p className="text-sm font-semibold text-black dark:text-white">
                  {isEn ? 'No matching users found' : 'Tidak ada pengguna yang cocok'}
                </p>
                <p className="text-xs text-[#6D6D72] dark:text-[#AEAEB2] mt-1">
                  {isEn
                    ? 'Try another search term or switch filters.'
                    : 'Coba kata kunci lain atau ubah filter status.'}
                </p>
              </div>
            ) : (
              <div className="space-y-2.5 pb-6">
                {filteredUsers.map((u) => {
                  const roleBadgeClass =
                    u.role === 'admin'
                      ? 'bg-violet-500/12 text-violet-700 dark:text-violet-300'
                      : u.role === 'moderator'
                        ? 'bg-sky-500/12 text-sky-700 dark:text-sky-300'
                        : 'bg-black/[0.06] dark:bg-white/[0.08] text-[#6D6D72] dark:text-[#AEAEB2]';
                  return (
                    <div
                      key={u.id}
                      className="ios-grouped-card p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center gap-3 transition-colors"
                    >
                      <div className="flex items-start sm:items-center gap-3 flex-1 min-w-0">
                        <div className="relative shrink-0">
                          <Avatar name={u.displayName} avatarUrl={u.avatarUrl} size="md" />
                          <span
                            title={u.isOnline ? 'Online' : 'Offline'}
                            className={`absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-white dark:border-[#1C1C1E] ${
                              u.isOnline ? 'bg-emerald-500' : 'bg-[#8E8E93]/60'
                            }`}
                          />
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[14.5px] font-semibold text-black dark:text-white truncate max-w-[200px]">
                              {u.displayName}
                            </span>
                            {u.isVerified && (
                              <BadgeCheck
                                className="h-4 w-4 text-[#007AFF] shrink-0"
                                aria-label={isEn ? 'Verified' : 'Terverifikasi'}
                              />
                            )}
                            <button
                              type="button"
                              onClick={() => void handleCopyId(u.id)}
                              title={isEn ? 'Copy Account ID' : 'Salin ID Akun'}
                              className="inline-flex items-center gap-1 rounded-md bg-black/[0.05] dark:bg-white/[0.08] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[#6D6D72] dark:text-[#AEAEB2] hover:bg-black/[0.1] cursor-pointer"
                            >
                              #{u.id}
                              {copiedId === u.id ? (
                                <Check className="h-2.5 w-2.5 text-emerald-500" />
                              ) : (
                                <Copy className="h-2.5 w-2.5 opacity-60" />
                              )}
                            </button>
                            <span
                              className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold capitalize ${roleBadgeClass}`}
                            >
                              {u.role}
                            </span>
                            {u.isSuspended && (
                              <span className="inline-flex items-center gap-1 rounded-md bg-red-500/12 px-1.5 py-0.5 text-[10.5px] font-semibold text-red-600 dark:text-red-400">
                                <Ban className="h-2.5 w-2.5" />
                                {isEn ? 'Suspended' : 'Ditangguhkan'}
                              </span>
                            )}
                          </div>

                          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-[#6D6D72] dark:text-[#AEAEB2]">
                            <span
                              className={`inline-flex items-center gap-1 font-medium ${
                                u.isOnline ? 'text-emerald-600 dark:text-emerald-400' : ''
                              }`}
                            >
                              <span
                                className={`h-1.5 w-1.5 rounded-full ${
                                  u.isOnline ? 'bg-emerald-500 animate-pulse' : 'bg-[#8E8E93]/60'
                                }`}
                              />
                              {formatAdminLastSeen(u.lastSeenAt, u.isOnline, language)}
                            </span>
                            {u.username && <span>@{u.username}</span>}
                            {u.phoneNumber && <span className="font-mono text-[11.5px]">{u.phoneNumber}</span>}
                            {u.email && <span className="truncate max-w-[200px]">{u.email}</span>}
                          </div>

                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 text-[11px] text-[#8E8E93]">
                            <span className="uppercase font-medium">{u.authProvider}</span>
                            <span>·</span>
                            <span>
                              {u.roomCount} {isEn ? 'rooms' : 'ruang'}
                            </span>
                            <span>·</span>
                            <span>
                              {u.messageCount} {isEn ? 'messages' : 'pesan'}
                            </span>
                            {u.about && (
                              <>
                                <span>·</span>
                                <span className="truncate max-w-[210px] italic">“{u.about}”</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0 sm:pl-2">
                        <button
                          type="button"
                          onClick={() => void openDetailModal(u)}
                          className="inline-flex h-8.5 items-center gap-1 rounded-[10px] bg-black/[0.05] dark:bg-white/[0.08] px-2.5 text-[12px] font-semibold text-black dark:text-white hover:bg-black/[0.1] cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          {isEn ? 'Info' : 'Detail'}
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(u)}
                          className="inline-flex h-8.5 items-center gap-1 rounded-[10px] ios-accent-bg px-2.5 text-[12px] font-semibold text-white active:scale-95 transition-all cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeletingUser(u)}
                          aria-label={`${isEn ? 'Delete' : 'Hapus'} ${u.displayName}`}
                          className="inline-flex h-8.5 w-8.5 items-center justify-center rounded-[10px] bg-red-500/10 text-red-600 dark:text-red-400 hover:bg-red-500/15 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Toast pill */}
        {toast && (
          <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 z-50 inline-flex items-center gap-1.5 rounded-full ios-accent-bg px-4 py-2 text-xs font-semibold text-white shadow-lg whitespace-nowrap">
            <Check className="h-3.5 w-3.5" />
            {toast}
          </div>
        )}

        {/* Edit / Create User Sheet */}
        {(editingUser || creatingOpen) && (
          <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/45 backdrop-blur-sm p-4">
            <form
              onSubmit={handleSaveUser}
              className="w-full max-w-lg max-h-[90%] overflow-y-auto ios-grouped-card p-5 sm:p-6 shadow-2xl space-y-4"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-black dark:text-white">
                    {creatingOpen
                      ? isEn
                        ? 'Create New Account'
                        : 'Buat Akun Pengguna Baru'
                      : `${isEn ? 'Edit Account' : 'Edit Akun'} #${editingUser?.id}`}
                  </h3>
                  {editingUser && (
                    <p className="text-[11.5px] font-mono text-[#8E8E93] truncate max-w-[300px]">
                      UID: {editingUser.uid}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditingUser(null);
                    setCreatingOpen(false);
                  }}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/[0.06] dark:bg-white/[0.1] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {modalError && (
                <div className="rounded-[10px] bg-red-500/10 border border-red-500/20 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                  {modalError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11.5px] font-semibold text-[#6D6D72] dark:text-[#AEAEB2] mb-1">
                    {isEn ? 'Display Name *' : 'Nama Tampilan *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={fDisplayName}
                    onChange={(e) => setFDisplayName(e.target.value)}
                    className="w-full h-10 rounded-[11px] bg-[#E5E5EA]/70 dark:bg-[#2C2C2E] px-3 text-sm text-black dark:text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11.5px] font-semibold text-[#6D6D72] dark:text-[#AEAEB2] mb-1">
                    Username
                  </label>
                  <input
                    type="text"
                    value={fUsername}
                    onChange={(e) => setFUsername(e.target.value)}
                    placeholder="nama_pengguna"
                    className="w-full h-10 rounded-[11px] bg-[#E5E5EA]/70 dark:bg-[#2C2C2E] px-3 text-sm text-black dark:text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11.5px] font-semibold text-[#6D6D72] dark:text-[#AEAEB2] mb-1">
                    Email
                  </label>
                  <input
                    type="email"
                    value={fEmail}
                    onChange={(e) => setFEmail(e.target.value)}
                    placeholder="user@email.com"
                    className="w-full h-10 rounded-[11px] bg-[#E5E5EA]/70 dark:bg-[#2C2C2E] px-3 text-sm text-black dark:text-white outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11.5px] font-semibold text-[#6D6D72] dark:text-[#AEAEB2] mb-1">
                    {isEn ? 'Phone Number' : 'Nomor Telepon'}
                  </label>
                  <input
                    type="text"
                    value={fPhone}
                    onChange={(e) => setFPhone(e.target.value)}
                    placeholder="+6281234567890"
                    className="w-full h-10 rounded-[11px] bg-[#E5E5EA]/70 dark:bg-[#2C2C2E] px-3 text-sm text-black dark:text-white outline-none font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11.5px] font-semibold text-[#6D6D72] dark:text-[#AEAEB2] mb-1">
                  {isEn ? 'Bio / About' : 'Info / Bio'}
                </label>
                <input
                  type="text"
                  value={fAbout}
                  onChange={(e) => setFAbout(e.target.value)}
                  className="w-full h-10 rounded-[11px] bg-[#E5E5EA]/70 dark:bg-[#2C2C2E] px-3 text-sm text-black dark:text-white outline-none"
                />
              </div>

              <div>
                <label className="block text-[11.5px] font-semibold text-[#6D6D72] dark:text-[#AEAEB2] mb-1">
                  {isEn ? 'Avatar URL (https://...)' : 'URL Foto Profil (https://...)'}
                </label>
                <input
                  type="url"
                  value={fAvatarUrl}
                  onChange={(e) => setFAvatarUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full h-10 rounded-[11px] bg-[#E5E5EA]/70 dark:bg-[#2C2C2E] px-3 text-sm text-black dark:text-white outline-none"
                />
              </div>

              <div>
                <label className="block text-[11.5px] font-semibold text-[#6D6D72] dark:text-[#AEAEB2] mb-1.5">
                  {isEn ? 'Account Role' : 'Peran Akun'}
                </label>
                <div className="grid grid-cols-3 gap-1.5 rounded-[12px] bg-[#E5E5EA]/70 dark:bg-[#2C2C2E] p-1">
                  {(['user', 'moderator', 'admin'] as AdminUserRole[]).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setFRole(r)}
                      className={`h-8 rounded-[9px] text-xs font-semibold capitalize transition-all cursor-pointer ${
                        fRole === r
                          ? 'bg-white dark:bg-[#48484A] text-black dark:text-white shadow-xs'
                          : 'text-[#6D6D72] dark:text-[#AEAEB2]'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                <label className="flex-1 flex items-center justify-between gap-2 rounded-[12px] bg-[#E5E5EA]/50 dark:bg-[#2C2C2E] px-3 py-2.5 cursor-pointer">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-black dark:text-white">
                    <BadgeCheck className="h-4 w-4 text-[#007AFF]" />
                    {isEn ? 'Verified Badge' : 'Centang Verifikasi'}
                  </span>
                  <input
                    type="checkbox"
                    checked={fVerified}
                    onChange={(e) => setFVerified(e.target.checked)}
                    className="h-4 w-4 accent-[#007AFF]"
                  />
                </label>

                <label className="flex-1 flex items-center justify-between gap-2 rounded-[12px] bg-red-500/8 px-3 py-2.5 cursor-pointer">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-600 dark:text-red-400">
                    <Ban className="h-4 w-4" />
                    {isEn ? 'Suspend Account' : 'Tangguhkan Akun'}
                  </span>
                  <input
                    type="checkbox"
                    checked={fSuspended}
                    onChange={(e) => setFSuspended(e.target.checked)}
                    className="h-4 w-4 accent-red-500"
                  />
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditingUser(null);
                    setCreatingOpen(false);
                  }}
                  className="h-10 rounded-[12px] bg-black/[0.06] dark:bg-white/[0.1] px-4 text-xs font-semibold text-black dark:text-white cursor-pointer"
                >
                  {isEn ? 'Cancel' : 'Batal'}
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="h-10 rounded-[12px] ios-accent-bg px-5 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {creatingOpen
                    ? isEn
                      ? 'Create Account'
                      : 'Buat Akun'
                    : isEn
                      ? 'Save Changes'
                      : 'Simpan Perubahan'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Account Detail Inspector */}
        {detailUser && (
          <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/45 backdrop-blur-sm p-4">
            <div className="w-full max-w-lg max-h-[88%] overflow-y-auto ios-grouped-card p-5 sm:p-6 shadow-2xl space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <Avatar name={detailUser.user.displayName} avatarUrl={detailUser.user.avatarUrl} size="lg" />
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-black dark:text-white truncate flex items-center gap-1.5">
                      {detailUser.user.displayName}
                      {detailUser.user.isVerified && <BadgeCheck className="h-4 w-4 text-[#007AFF]" />}
                    </h3>
                    <p className="text-xs font-mono text-[#8E8E93]">ID #{detailUser.user.id}</p>
                    <p
                      className={`text-xs font-semibold mt-0.5 ${
                        detailUser.user.isOnline
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-[#8E8E93]'
                      }`}
                    >
                      {formatAdminLastSeen(detailUser.user.lastSeenAt, detailUser.user.isOnline, language)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailUser(null)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/[0.06] dark:bg-white/[0.1] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="rounded-[14px] bg-black/[0.03] dark:bg-white/[0.05] p-3.5 text-xs space-y-1.5">
                <div className="flex justify-between gap-2">
                  <span className="text-[#8E8E93]">UID</span>
                  <span className="font-mono text-black dark:text-white break-all text-right">
                    {detailUser.user.uid}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#8E8E93]">{isEn ? 'Provider' : 'Login Via'}</span>
                  <span className="uppercase font-semibold text-black dark:text-white">
                    {detailUser.user.authProvider}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#8E8E93]">{isEn ? 'Phone' : 'Telepon'}</span>
                  <span className="font-mono text-black dark:text-white">
                    {detailUser.user.phoneNumber || '-'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#8E8E93]">Email</span>
                  <span className="text-black dark:text-white truncate">{detailUser.user.email || '-'}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#8E8E93]">{isEn ? 'Joined' : 'Bergabung'}</span>
                  <span className="text-black dark:text-white">
                    {new Date(detailUser.user.createdAt).toLocaleString(isEn ? 'en-US' : 'id-ID')}
                  </span>
                </div>
              </div>

              {detailLoading ? (
                <div className="py-6 flex justify-center">
                  <Loader2 className="h-5 w-5 animate-spin ios-accent-text" />
                </div>
              ) : (
                <>
                  {detailUser.location && (
                    <div className="rounded-[14px] bg-emerald-500/8 border border-emerald-500/20 p-3 text-xs flex items-center gap-2">
                      <MapPin className="h-4 w-4 text-emerald-600 shrink-0" />
                      <div className="min-w-0">
                        <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                          {detailUser.location.label || (isEn ? 'Shared location' : 'Lokasi aktif')}
                        </div>
                        <div className="font-mono text-[11px] text-[#6D6D72] dark:text-[#AEAEB2]">
                          {detailUser.location.lat.toFixed(5)}, {detailUser.location.lng.toFixed(5)}
                        </div>
                      </div>
                    </div>
                  )}

                  <div>
                    <h4 className="text-[11.5px] font-semibold uppercase tracking-wide text-[#8E8E93] mb-1.5">
                      {isEn ? `Rooms Joined (${detailUser.rooms.length})` : `Ruang Diikuti (${detailUser.rooms.length})`}
                    </h4>
                    {detailUser.rooms.length === 0 ? (
                      <p className="text-xs text-[#8E8E93] italic">
                        {isEn ? 'Not in any room yet.' : 'Belum tergabung di ruang chat.'}
                      </p>
                    ) : (
                      <div className="space-y-1 max-h-36 overflow-y-auto">
                        {detailUser.rooms.map((r) => (
                          <div
                            key={r.id}
                            className="flex items-center justify-between rounded-[10px] bg-black/[0.03] dark:bg-white/[0.05] px-3 py-1.5 text-xs"
                          >
                            <span className="font-medium text-black dark:text-white truncate">
                              #{r.id} · {r.name}
                            </span>
                            <span className="text-[10.5px] text-[#8E8E93] capitalize shrink-0 ml-2">
                              {r.role}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {detailUser.sessions.length > 0 && (
                    <div>
                      <h4 className="text-[11.5px] font-semibold uppercase tracking-wide text-[#8E8E93] mb-1.5">
                        {isEn ? 'Devices / Sessions' : 'Perangkat / Sesi'}
                      </h4>
                      <div className="space-y-1 max-h-28 overflow-y-auto">
                        {detailUser.sessions.map((s) => (
                          <div
                            key={s.id}
                            className="flex items-center gap-2 rounded-[10px] bg-black/[0.03] dark:bg-white/[0.05] px-3 py-1.5 text-xs"
                          >
                            <Smartphone className="h-3.5 w-3.5 text-[#8E8E93] shrink-0" />
                            <span className="truncate flex-1 text-black dark:text-white">{s.deviceLabel}</span>
                            <span className="text-[10.5px] text-[#8E8E93] shrink-0">
                              {formatAdminLastSeen(s.lastActiveAt, false, language)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setDeletingUser(detailUser.user)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[11px] bg-red-500/10 px-3 text-xs font-semibold text-red-600 dark:text-red-400 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {isEn ? 'Delete' : 'Hapus'}
                </button>
                <button
                  type="button"
                  onClick={() => openEditModal(detailUser.user)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[11px] ios-accent-bg px-4 text-xs font-semibold text-white cursor-pointer"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  {isEn ? 'Edit Account' : 'Edit Akun'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Delete confirmation modal */}
        {deletingUser && (
          <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm ios-grouped-card p-5 shadow-2xl space-y-3 text-center">
              <span className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-full bg-red-500/12 text-red-600 dark:text-red-400">
                <Trash2 className="h-5 w-5" />
              </span>
              <h3 className="text-base font-bold text-black dark:text-white">
                {isEn ? `Delete #${deletingUser.id}?` : `Hapus Akun #${deletingUser.id}?`}
              </h3>
              <p className="text-xs text-[#6D6D72] dark:text-[#AEAEB2]">
                {isEn
                  ? `Account "${deletingUser.displayName}" and its messages will be permanently deleted.`
                  : `Akun "${deletingUser.displayName}" beserta riwayat pesannya akan dihapus permanen.`}
              </p>
              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDeletingUser(null)}
                  className="flex-1 h-10 rounded-[12px] bg-black/[0.06] dark:bg-white/[0.1] text-xs font-semibold text-black dark:text-white cursor-pointer"
                >
                  {isEn ? 'Cancel' : 'Batal'}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleConfirmDelete()}
                  className="flex-1 h-10 rounded-[12px] bg-red-600 text-xs font-semibold text-white flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {isEn ? 'Delete' : 'Hapus Permanen'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
