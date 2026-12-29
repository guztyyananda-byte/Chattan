import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Flag,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { getReportReasonLabel } from '../utils/privacySecurity';

export interface AdminReportDTO {
  id: number;
  reporterId: number;
  reporterName: string;
  targetUserId: number;
  targetName: string;
  targetUsername: string | null;
  targetSuspended: boolean;
  roomId: number | null;
  reason: string;
  note: string;
  status: 'pending' | 'reviewed' | 'resolved' | string;
  adminNote: string;
  createdAt: string;
  resolvedAt: string | null;
}

interface AdminReportsSectionProps {
  token: string;
  isEn?: boolean;
  onNotify?: (msg: string) => void;
}

export function AdminReportsSection({ token, isEn = false, onNotify }: AdminReportsSectionProps) {
  const [expanded, setExpanded] = useState(true);
  const [loading, setLoading] = useState(false);
  const [reports, setReports] = useState<AdminReportDTO[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [updatingId, setUpdatingId] = useState<number | null>(null);

  const loadReports = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch('/api/admin/reports', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = (await res.json()) as { reports: AdminReportDTO[]; pendingCount: number };
        setReports(data.reports);
        setPendingCount(data.pendingCount);
      }
    } catch {
      // keep calm
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadReports();
    const timer = window.setInterval(() => void loadReports(), 8000);
    return () => window.clearInterval(timer);
  }, [loadReports]);

  const handleUpdateStatus = async (reportId: number, status: 'reviewed' | 'resolved') => {
    setUpdatingId(reportId);
    try {
      const res = await fetch(`/api/admin/reports/${reportId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ status }),
      });
      if (res.ok) {
        onNotify?.(status === 'resolved' ? 'Laporan ditandai selesai.' : 'Laporan ditandai ditinjau.');
        await loadReports();
      }
    } finally {
      setUpdatingId(null);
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
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[#FF3B30]/12 text-[#FF3B30]">
            <Flag className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-[14px] font-bold text-black dark:text-white truncate">
                {isEn ? 'User Reports' : 'Laporan Pengguna'}
              </span>
              {pendingCount > 0 && (
                <span className="rounded-full bg-[#FF3B30] px-2 py-0.5 text-[10px] font-bold text-white tabular-nums">
                  {pendingCount} baru
                </span>
              )}
            </div>
            <div className="text-[11px] text-[#8E8E93]">
              {isEn
                ? 'Reports submitted from contact profiles'
                : 'Laporan masuk langsung dari fitur Laporkan Pengguna'}
            </div>
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void loadReports()}
            aria-label="Segarkan laporan"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/[0.05] dark:bg-white/[0.08] text-[#6D6D72] dark:text-[#AEAEB2] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-label={expanded ? 'Ciutkan laporan' : 'Tampilkan laporan'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/[0.05] dark:bg-white/[0.08] text-[#6D6D72] dark:text-[#AEAEB2] cursor-pointer"
          >
            {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {expanded && (
        <div className="p-3.5 space-y-2.5">
          {loading && reports.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-5 text-[12px] text-[#8E8E93]">
              <Loader2 className="h-4 w-4 animate-spin" /> Memuat laporan...
            </div>
          ) : reports.length === 0 ? (
            <div className="py-5 text-center text-[12.5px] text-[#8E8E93]">
              {isEn ? 'No user reports yet.' : 'Belum ada laporan pengguna masuk.'}
            </div>
          ) : (
            <div className="max-h-64 overflow-y-auto chat-scrollbar space-y-2 pr-0.5">
              {reports.map((rep) => {
                const isPending = rep.status === 'pending';
                const isResolved = rep.status === 'resolved';
                return (
                  <div
                    key={rep.id}
                    className="rounded-[12px] border border-black/[0.06] dark:border-white/[0.08] bg-black/[0.02] dark:bg-white/[0.03] p-3 space-y-2"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[13px] font-semibold text-black dark:text-white">
                            {rep.targetName}
                          </span>
                          <span className="rounded-full bg-[#FF3B30]/12 px-2 py-0.5 text-[10px] font-semibold text-[#FF3B30]">
                            {getReportReasonLabel(rep.reason)}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              isResolved
                                ? 'bg-[#34C759]/15 text-[#1D7A36] dark:text-[#30D158]'
                                : isPending
                                  ? 'bg-[#FF9500]/15 text-[#B45309] dark:text-[#FFD60A]'
                                  : 'bg-[#007AFF]/15 text-[#007AFF]'
                            }`}
                          >
                            {isResolved ? 'Selesai' : isPending ? 'Menunggu' : 'Ditinjau'}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#8E8E93]">
                          Dilaporkan oleh <strong className="text-black/80 dark:text-white/80">{rep.reporterName}</strong> ·{' '}
                          <span className="font-mono tabular-nums">
                            {new Date(rep.createdAt).toLocaleString('id-ID')}
                          </span>
                        </div>
                      </div>
                    </div>

                    {rep.note && (
                      <p className="rounded-[8px] bg-white/80 dark:bg-[#1C1C1E] px-2.5 py-1.5 text-[12px] text-[#3C3C43] dark:text-[#EBEBF5]">
                        &ldquo;{rep.note}&rdquo;
                      </p>
                    )}

                    {!isResolved && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {isPending && (
                          <button
                            type="button"
                            disabled={updatingId === rep.id}
                            onClick={() => void handleUpdateStatus(rep.id, 'reviewed')}
                            className="inline-flex h-7 items-center gap-1 rounded-full bg-[#007AFF]/12 px-2.5 text-[11px] font-semibold text-[#007AFF] cursor-pointer disabled:opacity-60"
                          >
                            <Clock className="h-3 w-3" /> Tandai Ditinjau
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={updatingId === rep.id}
                          onClick={() => void handleUpdateStatus(rep.id, 'resolved')}
                          className="inline-flex h-7 items-center gap-1 rounded-full bg-[#34C759]/15 px-2.5 text-[11px] font-semibold text-[#1D7A36] dark:text-[#30D158] cursor-pointer disabled:opacity-60"
                        >
                          <CheckCircle2 className="h-3 w-3" /> Selesaikan
                        </button>
                        {rep.targetSuspended && (
                          <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[#FF9500]">
                            <AlertTriangle className="h-3 w-3" /> Akun sudah ditangguhkan
                          </span>
                        )}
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
