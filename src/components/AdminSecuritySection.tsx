import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { validateNewAdminPin } from '../utils/adminPin';

interface AdminPinSecurityInfo {
  sessionSource: 'sso' | 'pin';
  configured: boolean;
  envOverride: boolean;
  algorithm: 'scrypt' | 'env';
  updatedAt: string | null;
  claimedAt: string | null;
}

interface AdminSecuritySectionProps {
  token: string;
  isEn: boolean;
  onNotify: (msg: string) => void;
}

function formatDateTime(iso: string | null, isEn: boolean): string {
  if (!iso) return isEn ? 'Not set yet' : 'Belum pernah diatur';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(isEn ? 'en-US' : 'id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function AdminSecuritySection({ token, isEn, onNotify }: AdminSecuritySectionProps) {
  const [expanded, setExpanded] = useState(false);
  const [info, setInfo] = useState<AdminPinSecurityInfo | null>(null);
  const [loading, setLoading] = useState(false);

  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [showPins, setShowPins] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const loadInfo = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/pin/security', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return;
      const data = (await res.json()) as AdminPinSecurityInfo;
      setInfo(data);
    } catch {
      // ignore transient network error
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadInfo();
  }, [loadInfo]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (info?.envOverride) {
      setError(
        isEn
          ? 'PIN is locked by server environment variable ADMIN_PASSCODE.'
          : 'PIN sedang dikunci oleh variabel server ADMIN_PASSCODE.',
      );
      return;
    }

    const requiresCurrentPin = info?.sessionSource !== 'sso' && info?.configured;
    if (requiresCurrentPin && !currentPin.trim()) {
      setError(
        isEn
          ? 'Enter your current PIN to confirm this change.'
          : 'Masukkan PIN saat ini untuk konfirmasi perubahan.',
      );
      return;
    }

    const checked = validateNewAdminPin(newPin, confirmPin, isEn);
    if (!checked.ok) {
      setError(checked.error);
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/admin/pin/update', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ...(requiresCurrentPin ? { currentPin: currentPin.trim() } : {}),
          newPin: checked.pin,
          confirmPin: confirmPin.trim(),
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        updatedAt?: string;
        error?: string;
      } | null;

      if (!res.ok || !data?.ok) {
        setError(
          data?.error ||
            (isEn ? 'Failed to update Admin PIN.' : 'Gagal memperbarui PIN Admin.'),
        );
        return;
      }

      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      setInfo((prev) =>
        prev
          ? {
              ...prev,
              configured: true,
              algorithm: 'scrypt',
              updatedAt: data.updatedAt ?? new Date().toISOString(),
            }
          : prev,
      );
      const okText = isEn
        ? 'New Admin PIN saved securely with scrypt in PostgreSQL.'
        : 'PIN Admin baru berhasil disimpan dengan enkripsi scrypt di PostgreSQL.';
      setSuccessMsg(okText);
      onNotify(okText);
    } catch {
      setError(isEn ? 'Connection error while saving PIN.' : 'Gagal terhubung ke server saat menyimpan PIN.');
    } finally {
      setSaving(false);
    }
  };

  const requiresCurrentPin = info?.sessionSource !== 'sso' && info?.configured;

  return (
    <section className="ios-grouped-card overflow-hidden">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
            <KeyRound className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[13.5px] font-bold text-black dark:text-white">
                {isEn ? 'Admin PIN Security' : 'Keamanan PIN Admin'}
              </h3>
              <span className="rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-300">
                {info?.envOverride
                  ? 'ENV Override'
                  : info?.configured
                    ? 'PostgreSQL · scrypt'
                    : isEn
                      ? 'Not Set'
                      : 'Belum Diatur'}
              </span>
            </div>
            <p className="text-[11.5px] text-[#6D6D72] dark:text-[#AEAEB2] truncate">
              {loading && !info
                ? isEn
                  ? 'Loading security status...'
                  : 'Memuat status keamanan...'
                : isEn
                  ? `Last updated: ${formatDateTime(info?.updatedAt ?? null, true)}`
                  : `Terakhir diperbarui: ${formatDateTime(info?.updatedAt ?? null, false)}`}
            </p>
          </div>
        </div>
        {expanded ? (
          <ChevronUp className="h-4 w-4 text-[#8E8E93] shrink-0" />
        ) : (
          <ChevronDown className="h-4 w-4 text-[#8E8E93] shrink-0" />
        )}
      </button>

      {expanded && (
        <div className="border-t border-black/[0.06] dark:border-white/[0.08] px-4 py-4 space-y-3.5">
          <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-[#6D6D72] dark:text-[#AEAEB2]">
            <span className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#F2F2F7] dark:bg-[#2C2C2E] px-2.5 py-1">
              <Database className="h-3.5 w-3.5 text-[#007AFF] dark:text-[#0A84FF]" />
              {isEn ? 'Stored in PostgreSQL (admin_credentials)' : 'Tersimpan di PostgreSQL (admin_credentials)'}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#F2F2F7] dark:bg-[#2C2C2E] px-2.5 py-1">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
              {isEn ? 'Async scrypt + 16-byte random salt' : 'scrypt asinkron + salt acak 16 byte'}
            </span>
          </div>

          {info?.envOverride ? (
            <div className="rounded-[12px] border border-amber-500/30 bg-amber-500/10 p-3 text-[12px] text-amber-900 dark:text-amber-200 flex items-start gap-2">
              <Lock className="h-4 w-4 shrink-0 mt-0.5" />
              <p>
                {isEn
                  ? 'ADMIN_PASSCODE environment variable is active and overrides the PostgreSQL PIN. Remove it from server settings to rotate the PIN here.'
                  : 'Variabel server ADMIN_PASSCODE sedang aktif dan menimpa PIN PostgreSQL. Kosongkan variabel tersebut di pengaturan server untuk mengatur PIN di sini.'}
              </p>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
              {info?.sessionSource === 'sso' && info.configured && (
                <p className="text-[11.5px] text-sky-700 dark:text-sky-300 bg-sky-500/10 border border-sky-500/20 rounded-[10px] px-3 py-2">
                  {isEn
                    ? 'You signed in with a verified Admin account, so you can set or reset a forgotten PIN directly.'
                    : 'Anda masuk lewat akun Admin terverifikasi, jadi Anda dapat mengatur ulang PIN baru secara langsung (termasuk jika lupa PIN lama).'}
                </p>
              )}

              <div className={`grid grid-cols-1 ${requiresCurrentPin ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} gap-2.5`}>
                {requiresCurrentPin && (
                  <label className="block space-y-1">
                    <span className="text-[11.5px] font-medium text-[#6D6D72] dark:text-[#AEAEB2]">
                      {isEn ? 'Current PIN' : 'PIN Saat Ini'}
                    </span>
                    <input
                      type={showPins ? 'text' : 'password'}
                      inputMode="numeric"
                      autoComplete="current-password"
                      value={currentPin}
                      onChange={(e) => setCurrentPin(e.target.value)}
                      placeholder="••••••"
                      className="w-full h-10 rounded-[10px] border border-black/[0.12] dark:border-white/[0.14] bg-white dark:bg-[#1C1C1E] px-3 text-[13px] font-mono text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                    />
                  </label>
                )}

                <label className="block space-y-1">
                  <span className="text-[11.5px] font-medium text-[#6D6D72] dark:text-[#AEAEB2]">
                    {isEn ? 'New PIN (6–12 digits)' : 'PIN Baru (6–12 digit)'}
                  </span>
                  <input
                    type={showPins ? 'text' : 'password'}
                    inputMode="numeric"
                    autoComplete="new-password"
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value.replace(/\D+/g, '').slice(0, 12))}
                    placeholder={isEn ? 'e.g. 258046' : 'mis. 258046'}
                    className="w-full h-10 rounded-[10px] border border-black/[0.12] dark:border-white/[0.14] bg-white dark:bg-[#1C1C1E] px-3 text-[13px] font-mono text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11.5px] font-medium text-[#6D6D72] dark:text-[#AEAEB2]">
                    {isEn ? 'Confirm New PIN' : 'Konfirmasi PIN Baru'}
                  </span>
                  <input
                    type={showPins ? 'text' : 'password'}
                    inputMode="numeric"
                    autoComplete="new-password"
                    value={confirmPin}
                    onChange={(e) => setConfirmPin(e.target.value.replace(/\D+/g, '').slice(0, 12))}
                    placeholder={isEn ? 'Repeat new PIN' : 'Ulangi PIN baru'}
                    className="w-full h-10 rounded-[10px] border border-black/[0.12] dark:border-white/[0.14] bg-white dark:bg-[#1C1C1E] px-3 text-[13px] font-mono text-black dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                  />
                </label>
              </div>

              {error && (
                <div className="rounded-[10px] bg-red-500/10 border border-red-500/25 px-3 py-2 text-[12px] font-medium text-red-700 dark:text-red-300">
                  {error}
                </div>
              )}

              {successMsg && (
                <div className="rounded-[10px] bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 text-[12px] font-medium text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{successMsg}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => setShowPins((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[#6D6D72] dark:text-[#AEAEB2] hover:text-black dark:hover:text-white cursor-pointer"
                >
                  {showPins ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  {showPins
                    ? isEn
                      ? 'Hide digits'
                      : 'Sembunyikan angka'
                    : isEn
                      ? 'Show digits'
                      : 'Lihat angka'}
                </button>

                <button
                  type="submit"
                  disabled={saving}
                  className="h-9 inline-flex items-center gap-1.5 rounded-[10px] bg-emerald-600 px-4 text-[12.5px] font-semibold text-white hover:bg-emerald-700 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-60"
                >
                  {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <KeyRound className="h-3.5 w-3.5" />}
                  {isEn ? 'Save New PIN' : 'Simpan PIN Baru'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </section>
  );
}
