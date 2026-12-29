import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, Radio, RefreshCw, ShieldAlert, Square, X } from 'lucide-react';

interface AdminLiveOverview {
  summary: {
    totalStreams: number;
    liveNow: number;
    scheduledCount: number;
    totalGiftCoins: number;
  };
  activeStreams: Array<{
    id: number;
    title: string;
    status: string;
    hostName: string;
    viewerCount: number;
    totalLikes: number;
    totalGiftCoins: number;
    startedAt: string | null;
  }>;
  pendingReports: Array<{
    id: number;
    streamId: number;
    streamTitle: string;
    reporterName: string;
    reason: string;
    note: string;
    status: string;
    createdAt: string;
  }>;
  adapter: {
    provider: string;
    configured: boolean;
    commissionPct: number;
    paymentAdapter: {
      provider: string;
      configured: boolean;
    };
  };
}

interface AdminLiveSectionProps {
  adminToken: string;
  isEn: boolean;
  onNotify: (msg: string) => void;
}

export function AdminLiveSection({ adminToken, isEn, onNotify }: AdminLiveSectionProps) {
  const [data, setData] = useState<AdminLiveOverview | null>(null);
  const [loading, setLoading] = useState(true);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/live/admin/overview', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (!res.ok) return;
      const json = (await res.json()) as AdminLiveOverview;
      setData(json);
    } finally {
      setLoading(false);
    }
  }, [adminToken]);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handleTerminate = async (streamId: number) => {
    const res = await fetch(`/api/live/admin/streams/${streamId}/terminate`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ reason: 'Dihentikan melalui Panel Admin' }),
    });
    if (res.ok) {
      onNotify(isEn ? 'Stream terminated.' : 'Siaran live berhasil dihentikan.');
      await loadOverview();
    }
  };

  const handleResolveReport = async (reportId: number, status: 'resolved' | 'dismissed') => {
    const res = await fetch(`/api/live/admin/reports/${reportId}/resolve`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ status }),
    });
    if (res.ok) {
      onNotify(isEn ? 'Live report updated.' : 'Laporan live diperbarui.');
      await loadOverview();
    }
  };

  return (
    <section className="rounded-[18px] border border-black/[0.08] dark:border-white/[0.1] bg-white dark:bg-[#1C1C1E] p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-[10px] bg-rose-500/15 text-rose-500">
            <Radio className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-[14px] font-bold text-black dark:text-white">
              {isEn ? 'Live Streaming Monitor' : 'Monitoring Live Streaming'}
            </h3>
            <p className="text-[11px] text-[#8E8E93]">
              {data
                ? `Media: ${data.adapter.configured ? data.adapter.provider.toUpperCase() : isEn ? 'Local/External URL' : 'Belum dikonfigurasi'} · Payment: ${data.adapter.paymentAdapter.configured ? data.adapter.paymentAdapter.provider.toUpperCase() : isEn ? 'Not set' : 'Belum diatur'} · Komisi ${data.adapter.commissionPct}%`
                : isEn
                  ? 'Loading live status...'
                  : 'Memuat status live...'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          aria-label="Refresh live overview"
          className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/[0.05] dark:bg-white/[0.08] text-[#6D6D72] cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {data && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {[
              { label: isEn ? 'Total Streams' : 'Total Siaran', val: data.summary.totalStreams },
              { label: 'LIVE', val: data.summary.liveNow },
              { label: isEn ? 'Scheduled' : 'Terjadwal', val: data.summary.scheduledCount },
              { label: isEn ? 'Gift Coins' : 'Koin Gift', val: data.summary.totalGiftCoins },
            ].map((item) => (
              <div key={item.label} className="rounded-[12px] bg-black/[0.03] dark:bg-white/[0.05] px-3 py-2">
                <div className="text-[10px] font-semibold uppercase text-[#8E8E93]">{item.label}</div>
                <div className="text-lg font-bold text-black dark:text-white">{item.val}</div>
              </div>
            ))}
          </div>

          {!data.adapter.configured && (
            <div className="flex items-center gap-2 rounded-[10px] bg-amber-500/10 border border-amber-500/20 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>
                {isEn
                  ? 'Set LIVE_RTMP_INGEST_URL & LIVE_HLS_BASE_URL (or LIVEKIT_URL) for managed broadcast ingest.'
                  : 'Atur LIVE_RTMP_INGEST_URL & LIVE_HLS_BASE_URL (atau LIVEKIT_URL) untuk server siaran publik.'}
              </span>
            </div>
          )}

          {data.activeStreams.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase text-[#8E8E93]">
                {isEn ? 'Active & Scheduled Streams' : 'Siaran Aktif & Terjadwal'}
              </div>
              <div className="divide-y divide-black/[0.06] dark:divide-white/[0.08]">
                {data.activeStreams.map((s) => (
                  <div key={s.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-black dark:text-white truncate">{s.title}</div>
                      <div className="text-[11px] text-[#8E8E93]">
                        {s.hostName} · {s.status.toUpperCase()} · {s.viewerCount} penonton · {s.totalGiftCoins} koin
                      </div>
                    </div>
                    {s.status === 'live' && (
                      <button
                        type="button"
                        onClick={() => void handleTerminate(s.id)}
                        className="inline-flex h-7 items-center gap-1 rounded-full bg-red-500/15 px-2.5 text-[11px] font-semibold text-red-600 dark:text-red-400 cursor-pointer shrink-0"
                      >
                        <Square className="h-2.5 w-2.5 fill-current" />
                        {isEn ? 'Stop' : 'Hentikan'}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {data.pendingReports.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase text-rose-500 flex items-center gap-1">
                <ShieldAlert className="h-3.5 w-3.5" />
                {isEn ? 'Pending Live Reports' : 'Laporan Live Menunggu'} ({data.pendingReports.length})
              </div>
              <div className="divide-y divide-black/[0.06] dark:divide-white/[0.08]">
                {data.pendingReports.map((r) => (
                  <div key={r.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <div className="font-semibold text-black dark:text-white truncate">
                        {r.streamTitle} — {r.reason}
                      </div>
                      <div className="text-[11px] text-[#8E8E93] truncate">
                        {r.reporterName}{r.note ? `: ${r.note}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleResolveReport(r.id, 'resolved')}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 cursor-pointer"
                        title={isEn ? 'Resolve' : 'Selesaikan'}
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleResolveReport(r.id, 'dismissed')}
                        className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-black/[0.06] dark:bg-white/[0.1] text-[#6D6D72] cursor-pointer"
                        title={isEn ? 'Dismiss' : 'Abaikan'}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
