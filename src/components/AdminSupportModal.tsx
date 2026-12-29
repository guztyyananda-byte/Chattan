import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Flag,
  Headphones,
  Loader2,
  MessageSquareHeart,
  SendHorizontal,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import {
  SUPPORT_CATEGORY_OPTIONS,
  getSupportCategoryLabel,
  type SupportCategory,
} from '../utils/supportChat';

interface SupportMessageDTO {
  id: number;
  senderRole: 'user' | 'admin' | string;
  senderName: string;
  category: string;
  body: string;
  status: string;
  createdAt: string;
}

interface AdminSupportModalProps {
  open: boolean;
  initialTab?: 'chat' | 'report';
  isEn?: boolean;
  defaultName?: string;
  defaultContact?: string;
  onClose: () => void;
}

const THREAD_TOKEN_STORAGE_KEY = 'obrol_support_thread_token';
const SENDER_NAME_STORAGE_KEY = 'obrol_support_sender_name';
const CONTACT_STORAGE_KEY = 'obrol_support_contact';

function getOrCreateThreadToken(): string {
  try {
    const existing = window.localStorage.getItem(THREAD_TOKEN_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{24,64}$/.test(existing)) {
      return existing;
    }
    const raw =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().slice(0, 8)
        : `obrol_${Date.now()}_${Math.random().toString(36).slice(2, 18)}`;
    const clean = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
    window.localStorage.setItem(THREAD_TOKEN_STORAGE_KEY, clean);
    return clean;
  } catch {
    return `obrol_fallback_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
  }
}

const QUICK_PROMPTS_ID = [
  'Kode OTP tidak masuk ke nomor saya',
  'Saya butuh bantuan masuk ke akun',
  'Ingin melaporkan pengguna spam',
  'Ada bug / error di aplikasi',
];

const QUICK_PROMPTS_EN = [
  'OTP code did not arrive',
  'Need help signing into my account',
  'Report a spamming user',
  'Found a bug in the app',
];

function formatClock(iso: string): string {
  try {
    return new Date(iso).toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function AdminSupportModal({
  open,
  initialTab = 'chat',
  isEn = false,
  defaultName = '',
  defaultContact = '',
  onClose,
}: AdminSupportModalProps) {
  const [tab, setTab] = useState<'chat' | 'report'>(initialTab);
  const [threadToken] = useState<string>(() => getOrCreateThreadToken());
  const [messages, setMessages] = useState<SupportMessageDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successNote, setSuccessNote] = useState<string | null>(null);

  const [senderName, setSenderName] = useState(() => {
    try {
      return window.localStorage.getItem(SENDER_NAME_STORAGE_KEY) || defaultName;
    } catch {
      return defaultName;
    }
  });
  const [contactInfo, setContactInfo] = useState(() => {
    try {
      return window.localStorage.getItem(CONTACT_STORAGE_KEY) || defaultContact;
    } catch {
      return defaultContact;
    }
  });
  const [chatBody, setChatBody] = useState('');
  const [reportCategory, setReportCategory] = useState<SupportCategory>('report_user');
  const [reportBody, setReportBody] = useState('');

  const listEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setError(null);
      setSuccessNote(null);
    }
  }, [open, initialTab]);

  const loadThread = useCallback(async () => {
    if (!open) return;
    try {
      const res = await fetch(
        `/api/support/thread?token=${encodeURIComponent(threadToken)}`,
      );
      if (!res.ok) return;
      const data = (await res.json()) as { messages?: SupportMessageDTO[] };
      setMessages(data.messages ?? []);
    } catch {
      // silent retry next interval
    } finally {
      setLoading(false);
    }
  }, [open, threadToken]);

  useEffect(() => {
    if (!open) return;
    setLoading(true);
    void loadThread();
    const timer = window.setInterval(() => void loadThread(), 5000);
    return () => window.clearInterval(timer);
  }, [open, loadThread]);

  useEffect(() => {
    if (open && tab === 'chat') {
      listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages.length, open, tab]);

  if (!open) return null;

  const persistIdentity = () => {
    try {
      window.localStorage.setItem(SENDER_NAME_STORAGE_KEY, senderName.trim());
      window.localStorage.setItem(CONTACT_STORAGE_KEY, contactInfo.trim());
    } catch {
      // ignore storage failure
    }
  };

  const submitMessage = async (category: SupportCategory, rawText: string) => {
    const clean = rawText.trim();
    if (!clean) {
      setError(
        isEn
          ? 'Please enter a message or report details.'
          : 'Tulis pesan atau detail laporan terlebih dahulu.',
      );
      return false;
    }
    setError(null);
    setSuccessNote(null);
    setSending(true);
    try {
      persistIdentity();
      const res = await fetch('/api/support/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          threadToken,
          senderName: senderName.trim() || 'Pengunjung',
          contactInfo: contactInfo.trim(),
          category,
          body: clean,
        }),
      });
      const data = (await res.json()) as { error?: string; message?: SupportMessageDTO };
      if (!res.ok) {
        setError(data.error || (isEn ? 'Failed to send message.' : 'Gagal mengirim pesan.'));
        return false;
      }
      if (data.message) {
        setMessages((prev) => [...prev, data.message!]);
      } else {
        await loadThread();
      }
      return true;
    } catch {
      setError(
        isEn
          ? 'Connection error. Please try again.'
          : 'Koneksi bermasalah. Silakan coba lagi.',
      );
      return false;
    } finally {
      setSending(false);
    }
  };

  const handleChatSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await submitMessage('chat', chatBody);
    if (ok) {
      setChatBody('');
      setSuccessNote(
        isEn
          ? 'Sent to Admin! Reply will appear here.'
          : 'Terkirim ke Admin! Balasan akan muncul langsung di sini.',
      );
    }
  };

  const handleReportSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await submitMessage(reportCategory, reportBody);
    if (ok) {
      setReportBody('');
      setTab('chat');
      setSuccessNote(
        isEn
          ? 'Report delivered to Admin Panel!'
          : 'Laporan berhasil dikirim langsung ke Panel Admin!',
      );
    }
  };

  const quickPrompts = isEn ? QUICK_PROMPTS_EN : QUICK_PROMPTS_ID;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-md p-3 sm:p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isEn ? 'Admin Chat & Report' : 'Chat Admin & Laporkan'}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-[26px] border border-white/20 dark:border-white/10 bg-[#F9F9FB] dark:bg-[#1C1C1E] shadow-[0_24px_80px_rgba(0,0,0,0.38)] animate-modal-in"
      >
        {/* Glowing Frosted Header */}
        <div className="relative overflow-hidden bg-gradient-to-br from-emerald-600 via-teal-600 to-sky-600 px-5 pt-4 pb-4 text-white shrink-0">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-10 -right-10 h-32 w-32 rounded-full bg-white/20 blur-2xl animate-admin-orb"
          />
          <div className="relative flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-[15px] bg-white/20 backdrop-blur-md border border-white/25 shadow-sm">
                <Headphones className="h-5 w-5 text-white" aria-hidden="true" />
                <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-[#34C759] ring-2 ring-teal-600 animate-presence-ping" />
              </div>
              <div className="min-w-0">
                <h2 className="text-[16px] font-bold tracking-tight flex items-center gap-1.5">
                  <span>{isEn ? 'Chat Admin & Report' : 'Chat Admin & Laporkan'}</span>
                  <ShieldCheck className="h-4 w-4 text-emerald-200 shrink-0" aria-hidden="true" />
                </h2>
                <p className="text-[11.5px] text-white/85 leading-snug">
                  {isEn
                    ? 'Direct line to Obrol Admin Panel'
                    : 'Pesan langsung masuk ke Panel Admin Obrol'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/20 hover:bg-white/30 text-white cursor-pointer transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Mode Tabs */}
          <div className="relative mt-3.5 grid grid-cols-2 gap-1 rounded-[12px] bg-black/20 p-1 backdrop-blur-sm">
            <button
              type="button"
              onClick={() => {
                setTab('chat');
                setError(null);
              }}
              className={`h-8 inline-flex items-center justify-center gap-1.5 rounded-[9px] text-[12px] font-semibold transition-all cursor-pointer ${
                tab === 'chat'
                  ? 'bg-white text-teal-800 shadow-sm'
                  : 'text-white/85 hover:text-white'
              }`}
            >
              <MessageSquareHeart className="h-3.5 w-3.5" />
              {isEn ? 'Admin Chat' : 'Chat Admin'}
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('report');
                setError(null);
              }}
              className={`h-8 inline-flex items-center justify-center gap-1.5 rounded-[9px] text-[12px] font-semibold transition-all cursor-pointer ${
                tab === 'report'
                  ? 'bg-white text-rose-700 shadow-sm'
                  : 'text-white/85 hover:text-white'
              }`}
            >
              <Flag className="h-3.5 w-3.5" />
              {isEn ? 'Report Issue' : 'Laporkan'}
            </button>
          </div>
        </div>

        {/* Alerts */}
        {(error || successNote) && (
          <div className="px-4 pt-3 shrink-0">
            {error && (
              <div className="rounded-[12px] bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 px-3 py-2 text-[12px] text-red-700 dark:text-red-300">
                {error}
              </div>
            )}
            {successNote && (
              <div className="flex items-center gap-2 rounded-[12px] bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 px-3 py-2 text-[12px] text-emerald-800 dark:text-emerald-200 animate-admin-unlock-pop">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>{successNote}</span>
              </div>
            )}
          </div>
        )}

        {/* Content */}
        {tab === 'chat' ? (
          <>
            {/* Optional identity strip */}
            <div className="grid grid-cols-2 gap-2 px-4 pt-3 pb-2 border-b border-black/[0.06] dark:border-white/[0.08] shrink-0">
              <input
                type="text"
                maxLength={60}
                value={senderName}
                onChange={(e) => setSenderName(e.target.value)}
                placeholder={isEn ? 'Your name (optional)' : 'Nama Anda (opsional)'}
                className="h-8.5 rounded-[10px] bg-black/[0.05] dark:bg-white/[0.07] px-3 text-[12px] text-black dark:text-white placeholder:text-[#8E8E93] outline-none"
              />
              <input
                type="text"
                maxLength={100}
                value={contactInfo}
                onChange={(e) => setContactInfo(e.target.value)}
                placeholder={isEn ? 'Phone / Email (optional)' : 'No. HP / Email (opsional)'}
                className="h-8.5 rounded-[10px] bg-black/[0.05] dark:bg-white/[0.07] px-3 text-[12px] text-black dark:text-white placeholder:text-[#8E8E93] outline-none"
              />
            </div>

            {/* Thread messages */}
            <div className="flex-1 overflow-y-auto chat-scrollbar p-4 space-y-2.5 min-h-[220px]">
              {loading ? (
                <div className="flex h-full items-center justify-center gap-2 text-[12px] text-[#8E8E93]">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {isEn ? 'Loading conversation...' : 'Memuat percakapan...'}
                </div>
              ) : messages.length === 0 ? (
                <div className="space-y-3 py-2 text-center">
                  <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-teal-500/12 text-teal-600 dark:text-teal-400">
                    <Sparkles className="h-5 w-5" />
                  </div>
                  <div>
                    <p className="text-[13.5px] font-semibold text-black dark:text-white">
                      {isEn ? 'Hi! How can Admin help?' : 'Halo! Ada yang bisa dibantu Admin?'}
                    </p>
                    <p className="mt-1 text-[11.5px] text-[#8E8E93]">
                      {isEn
                        ? 'Send a question or pick a quick topic below.'
                        : 'Kirim pesan langsung atau pilih topik cepat di bawah.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                    {quickPrompts.map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => setChatBody(p)}
                        className="rounded-full border border-teal-500/25 bg-teal-500/10 hover:bg-teal-500/20 px-3 py-1 text-[11px] font-medium text-teal-800 dark:text-teal-200 transition-colors cursor-pointer"
                      >
                        {p}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((m) => {
                  const isAdmin = m.senderRole === 'admin';
                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col ${isAdmin ? 'items-start animate-msg-in-left' : 'items-end animate-msg-in-right'}`}
                    >
                      <div
                        className={`max-w-[85%] rounded-[18px] px-3.5 py-2.5 text-[13px] leading-relaxed shadow-xs ${
                          isAdmin
                            ? 'bg-white dark:bg-[#2C2C2E] text-black dark:text-white border border-black/[0.06] dark:border-white/[0.08] rounded-bl-[6px]'
                            : 'bg-gradient-to-br from-teal-600 to-sky-600 text-white rounded-br-[6px]'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 mb-0.5">
                          <span
                            className={`text-[10px] font-bold ${
                              isAdmin ? 'text-teal-600 dark:text-teal-400' : 'text-white/85'
                            }`}
                          >
                            {isAdmin ? 'Admin Obrol' : m.senderName}
                          </span>
                          {!isAdmin && m.category !== 'chat' && (
                            <span className="rounded-full bg-white/20 px-1.5 py-[1px] text-[9px] font-bold uppercase tracking-wide">
                              {getSupportCategoryLabel(m.category, isEn)}
                            </span>
                          )}
                        </div>
                        <p className="whitespace-pre-wrap break-words">{m.body}</p>
                        <div
                          className={`mt-1 text-[9.5px] font-mono text-right ${
                            isAdmin ? 'text-[#8E8E93]' : 'text-white/75'
                          }`}
                        >
                          {formatClock(m.createdAt)}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={listEndRef} />
            </div>

            {/* Composer */}
            <form
              onSubmit={(e) => void handleChatSubmit(e)}
              className="flex items-center gap-2 border-t border-black/[0.08] dark:border-white/[0.08] bg-white/90 dark:bg-[#1C1C1E] p-3 shrink-0"
            >
              <input
                type="text"
                maxLength={1000}
                value={chatBody}
                onChange={(e) => setChatBody(e.target.value)}
                placeholder={isEn ? 'Type message to Admin...' : 'Tulis pesan untuk Admin...'}
                className="flex-1 h-10 rounded-full bg-black/[0.05] dark:bg-white/[0.08] px-4 text-[13px] text-black dark:text-white placeholder:text-[#8E8E93] outline-none focus:ring-2 focus:ring-teal-500/40"
              />
              <button
                type="submit"
                disabled={sending || !chatBody.trim()}
                aria-label="Kirim ke Admin"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-teal-600 to-sky-600 text-white shadow-sm hover:opacity-95 active:scale-95 disabled:opacity-45 cursor-pointer transition-all"
              >
                {sending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <SendHorizontal className="h-4 w-4" />
                )}
              </button>
            </form>
          </>
        ) : (
          /* Structured Report Tab */
          <form
            onSubmit={(e) => void handleReportSubmit(e)}
            className="flex-1 overflow-y-auto chat-scrollbar p-4 space-y-3.5"
          >
            <div className="space-y-1.5">
              <label className="block text-[11px] font-semibold uppercase tracking-wide text-[#8E8E93]">
                {isEn ? 'Report Category' : 'Kategori Laporan'}
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {SUPPORT_CATEGORY_OPTIONS.filter((c) => c.key !== 'chat').map((opt) => {
                  const active = reportCategory === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setReportCategory(opt.key)}
                      className={`h-9 rounded-[11px] px-2.5 text-[11.5px] font-semibold border transition-all cursor-pointer ${
                        active
                          ? 'border-rose-500 bg-rose-500/12 text-rose-700 dark:text-rose-300'
                          : 'border-black/[0.08] dark:border-white/[0.1] bg-black/[0.025] dark:bg-white/[0.04] text-[#6D6D72] dark:text-[#AEAEB2]'
                      }`}
                    >
                      {isEn ? opt.labelEn : opt.labelId}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-semibold text-[#8E8E93] mb-1">
                  {isEn ? 'Your Name' : 'Nama Anda'}
                </label>
                <input
                  type="text"
                  maxLength={60}
                  value={senderName}
                  onChange={(e) => setSenderName(e.target.value)}
                  placeholder={isEn ? 'Optional' : 'Opsional'}
                  className="w-full h-10 rounded-[12px] bg-black/[0.05] dark:bg-white/[0.07] px-3 text-[13px] text-black dark:text-white placeholder:text-[#8E8E93] outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-[#8E8E93] mb-1">
                  {isEn ? 'Phone / Email / @user' : 'No. HP / Email / @user'}
                </label>
                <input
                  type="text"
                  maxLength={100}
                  value={contactInfo}
                  onChange={(e) => setContactInfo(e.target.value)}
                  placeholder={isEn ? 'e.g. @user or email' : 'Contoh: 0812 / @user'}
                  className="w-full h-10 rounded-[12px] bg-black/[0.05] dark:bg-white/[0.07] px-3 text-[13px] text-black dark:text-white placeholder:text-[#8E8E93] outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#8E8E93] mb-1">
                {isEn ? 'Report Details' : 'Detail Laporan'}
              </label>
              <textarea
                rows={4}
                required
                maxLength={1000}
                value={reportBody}
                onChange={(e) => setReportBody(e.target.value)}
                placeholder={
                  isEn
                    ? 'Explain the issue, reported username, or error clearly...'
                    : 'Jelaskan kendala, nama pengguna yang dilaporkan, atau pesan error dengan jelas...'
                }
                className="w-full rounded-[14px] bg-black/[0.05] dark:bg-white/[0.07] p-3 text-[13px] text-black dark:text-white placeholder:text-[#8E8E93] outline-none resize-none focus:ring-2 focus:ring-rose-500/35"
              />
              <div className="mt-1 text-right text-[10.5px] font-mono text-[#8E8E93]">
                {reportBody.length}/1000
              </div>
            </div>

            <button
              type="submit"
              disabled={sending || !reportBody.trim()}
              className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-[14px] bg-gradient-to-r from-rose-600 to-orange-500 text-[13.5px] font-bold text-white shadow-md hover:opacity-95 active:scale-[0.98] disabled:opacity-50 cursor-pointer transition-all"
            >
              {sending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Flag className="h-4 w-4" />
              )}
              {isEn ? 'Send Report to Admin' : 'Kirim Laporan ke Admin'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
