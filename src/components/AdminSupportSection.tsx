import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Headphones,
  Loader2,
  MessageSquare,
  RefreshCw,
  SendHorizontal,
} from 'lucide-react';
import { getSupportCategoryLabel } from '../utils/supportChat';

interface SupportThreadMsg {
  id: number;
  senderRole: string;
  senderName: string;
  category: string;
  body: string;
  createdAt: string;
}

interface AdminSupportThreadDTO {
  threadToken: string;
  senderName: string;
  contactInfo: string;
  category: string;
  status: 'open' | 'replied' | 'resolved' | string;
  lastMessage: string;
  lastSenderRole: string;
  updatedAt: string;
  messageCount: number;
  messages: SupportThreadMsg[];
}

interface AdminSupportSectionProps {
  token: string;
  isEn?: boolean;
  onNotify?: (msg: string) => void;
}

export function AdminSupportSection({ token, isEn = false, onNotify }: AdminSupportSectionProps) {
  const [expanded, setExpanded] = useState(true);
  const [loading, setLoading] = useState(false);
  const [threads, setThreads] = useState<AdminSupportThreadDTO[]>([]);
  const [openCount, setOpenCount] = useState(0);
  const [activeToken, setActiveToken] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);

  const loadThreads = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch('/api/admin/support', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = (await res.json()) as {
          threads: AdminSupportThreadDTO[];
          openCount: number;
        };
        setThreads(data.threads);
        setOpenCount(data.openCount);
      }
    } catch {
      // keep calm
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadThreads();
    const timer = window.setInterval(() => void loadThreads(), 8000);
    return () => window.clearInterval(timer);
  }, [loadThreads]);

  const handleReply = async (e: FormEvent, threadToken: string) => {
    e.preventDefault();
    const body = replyText.trim();
    if (!body) return;
    setSending(true);
    try {
      const res = await fetch(`/api/admin/support/${encodeURIComponent(threadToken)}/reply`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ body }),
      });
      if (res.ok) {
        setReplyText('');
        onNotify?.('Balasan admin terkirim ke pengunjung.');
        await loadThreads();
      }
    } finally {
      setSending(false);
    }
  };

  const handleResolve = async (threadToken: string, status: 'resolved' | 'open') => {
    const res = await fetch(`/api/admin/support/${encodeURIComponent(threadToken)}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      onNotify?.(status === 'resolved' ? 'Chat ditandai selesai.' : 'Chat dibuka kembali.');
      await loadThreads();
    }
  };

  return (
    <section className="ios-grouped-card overflow-hidden">
      <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-black/[0.06] dark:border-white/[0.08]">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="flex flex-1 items-center gap-2.5 text-left cursor-pointer min-w-0"
        >
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-teal-500/12 text-teal-600 dark:text-teal-400">
            <Headphones className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[14px] font-bold text-black dark:text-white truncate">
                {isEn ? 'Admin Support Chat' : 'Chat & Laporan Pengunjung'}
              </span>
              {openCount > 0 && (
                <span className="rounded-full bg-teal-600 px-2 py-0.5 text-[10px] font-bold text-white tabular-nums">
                  {openCount} baru
                </span>
              )}
            </div>
            <div className="text-[11px] text-[#8E8E93]">
              {isEn
                ? 'Messages & reports sent from the first page'
                : 'Pesan & laporan langsung dari tombol Chat Admin di halaman depan'}
            </div>
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void loadThreads()}
            aria-label="Segarkan chat admin"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/[0.05] dark:bg-white/[0.08] text-[#6D6D72] dark:text-[#AEAEB2] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-label={expanded ? 'Ciutkan chat admin' : 'Tampilkan chat admin'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/[0.05] dark:bg-white/[0.08] text-[#6D6D72] dark:text-[#AEAEB2] cursor-pointer"
          >
            {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="p-3.5 space-y-2.5">
          {loading && threads.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-5 text-[12px] text-[#8E8E93]">
              <Loader2 className="h-4 w-4 animate-spin" /> Memuat pesan pengunjung...
            </div>
          ) : threads.length === 0 ? (
            <div className="py-5 text-center text-[12.5px] text-[#8E8E93]">
              {isEn
                ? 'No visitor chat messages yet.'
                : 'Belum ada pesan chat atau laporan dari halaman depan.'}
            </div>
          ) : (
            <div className="max-h-80 overflow-y-auto chat-scrollbar space-y-2 pr-0.5">
              {threads.map((th) => {
                const isOpen = activeToken === th.threadToken;
                const isResolved = th.status === 'resolved';
                return (
                  <div
                    key={th.threadToken}
                    className="rounded-[12px] border border-black/[0.06] dark:border-white/[0.08] bg-black/[0.02] dark:bg-white/[0.03] overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveToken(isOpen ? null : th.threadToken);
                        setReplyText('');
                      }}
                      className="w-full p-3 text-left flex items-start justify-between gap-2 cursor-pointer hover:bg-black/[0.02] dark:hover:bg-white/[0.03]"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-[13px] font-bold text-black dark:text-white truncate">
                            {th.senderName}
                          </span>
                          <span className="rounded-full bg-teal-500/15 px-2 py-[1px] text-[10px] font-semibold text-teal-700 dark:text-teal-300">
                            {getSupportCategoryLabel(th.category, isEn)}
                          </span>
                          {th.contactInfo && (
                            <span className="text-[11px] font-mono text-[#8E8E93] truncate">
                              {th.contactInfo}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-[12px] text-[#6D6D72] dark:text-[#AEAEB2] line-clamp-1">
                          {th.lastSenderRole === 'admin' ? 'Admin: ' : ''}
                          {th.lastMessage}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          isResolved
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : th.status === 'replied'
                              ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {isResolved ? 'Selesai' : th.status === 'replied' ? 'Dibalas' : 'Baru'}
                      </span>
                    </button>

                    {isOpen && (
                      <div className="border-t border-black/[0.06] dark:border-white/[0.08] p-3 space-y-2.5 bg-white/60 dark:bg-black/20">
                        <div className="max-h-44 overflow-y-auto chat-scrollbar space-y-1.5">
                          {th.messages.map((m) => {
                            const isAdm = m.senderRole === 'admin';
                            return (
                              <div
                                key={m.id}
                                className={`flex ${isAdm ? 'justify-end' : 'justify-start'}`}
                              >
                                <div
                                  className={`max-w-[85%] rounded-[12px] px-3 py-1.5 text-[12px] ${
                                    isAdm
                                      ? 'bg-teal-600 text-white'
                                      : 'bg-black/[0.06] dark:bg-white/[0.1] text-black dark:text-white'
                                  }`}
                                >
                                  <div className="font-semibold text-[9.5px] opacity-80">
                                    {isAdm ? 'Admin Obrol' : m.senderName}
                                  </div>
                                  <p className="whitespace-pre-wrap break-words">{m.body}</p>
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        <form
                          onSubmit={(e) => void handleReply(e, th.threadToken)}
                          className="flex items-center gap-1.5"
                        >
                          <input
                            type="text"
                            value={replyText}
                            onChange={(e) => setReplyText(e.target.value)}
                            placeholder="Ketik balasan sebagai Admin..."
                            className="flex-1 h-9 rounded-full bg-black/[0.06] dark:bg-white/[0.08] px-3.5 text-[12px] text-black dark:text-white placeholder:text-[#8E8E93] outline-none"
                          />
                          <button
                            type="submit"
                            disabled={sending || !replyText.trim()}
                            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-teal-600 text-white disabled:opacity-45 cursor-pointer"
                            aria-label="Kirim balasan"
                          >
                            {sending ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <SendHorizontal className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleResolve(th.threadToken, isResolved ? 'open' : 'resolved')
                            }
                            title={isResolved ? 'Buka kembali' : 'Tandai selesai'}
                            className="inline-flex h-9 items-center gap-1 rounded-full bg-emerald-500/15 px-3 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 cursor-pointer shrink-0"
                          >
                            {isResolved ? (
                              <MessageSquare className="h-3 w-3" />
                            ) : (
                              <CheckCircle2 className="h-3 w-3" />
                            )}
                            {isResolved ? 'Buka' : 'Selesai'}
                          </button>
                        </form>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
