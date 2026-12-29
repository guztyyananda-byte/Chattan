import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  ArchiveRestore,
  ArrowRightLeft,
  BarChart3,
  Check,
  Clock,
  Copy,
  Cpu,
  DatabaseBackup,
  Download,
  ExternalLink,
  FileText,
  History,
  Image as ImageIcon,
  Link2,
  Loader2,
  MessageSquare,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { authFetch } from '../lib/firebase';
import { formatFileSize, formatRoomTimestamp } from '../utils/chatLogic';
import {
  buildProcessingReportText,
  buildTransferSummaryText,
  validateBackupPayload,
  type ChatProcessingResult,
  type ValidatedBackupPayload,
} from '../utils/chatDataTools';
import { clearObrolDraftCache, estimateLocalStorageBytes } from '../utils/iosPreferences';

type DataTab = 'backup' | 'transfer' | 'history' | 'processing';

interface HistoryRoomDTO {
  roomId: number;
  name: string;
  slug: string;
  isDirect: boolean;
  isSelfChat: boolean;
  isPrivate: boolean;
  memberCount: number;
  messageCount: number;
  mediaCount: number;
  estimatedBytes: number;
  oldestMessageAt: string | null;
  latestMessageAt: string | null;
  latestSender: string | null;
  latestSnippet: string;
}

interface HistoryResponseDTO {
  rooms: HistoryRoomDTO[];
  summary: {
    roomCount: number;
    totalMessages: number;
    totalMedia: number;
  };
}

interface ProcessingResponseDTO extends ChatProcessingResult {
  roomCount: number;
  processedAt: string;
}

interface ChatDataCenterProps {
  onNotify: (message: string) => void;
  onJumpToRoom?: (roomId: number) => void;
  onRoomsUpdated?: () => void;
}

const LAST_BACKUP_STORAGE_KEY = 'obrol_last_backup_at';

function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export function ChatDataCenter({ onNotify, onJumpToRoom, onRoomsUpdated }: ChatDataCenterProps) {
  const [activeTab, setActiveTab] = useState<DataTab>('backup');

  // Backup state
  const [exportingBackup, setExportingBackup] = useState(false);
  const [exportingTranscript, setExportingTranscript] = useState(false);
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(() => {
    try {
      return localStorage.getItem(LAST_BACKUP_STORAGE_KEY);
    } catch {
      return null;
    }
  });

  // History state
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyData, setHistoryData] = useState<HistoryResponseDTO | null>(null);
  const [historySearch, setHistorySearch] = useState('');
  const [clearConfirm, setClearConfirm] = useState<{ scope: 'room' | 'all'; roomId?: number; roomName?: string } | null>(null);
  const [clearingHistory, setClearingHistory] = useState(false);

  // Transfer state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [parsedBackup, setParsedBackup] = useState<ValidatedBackupPayload | null>(null);
  const [transferFileName, setTransferFileName] = useState<string>('');
  const [transferError, setTransferError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<{
    importedRooms: number;
    importedMessages: number;
    skippedDuplicates: number;
    primaryRoomId: number | null;
  } | null>(null);
  const [copiedSummary, setCopiedSummary] = useState(false);

  // Processing state
  const [processingLoading, setProcessingLoading] = useState(false);
  const [processingData, setProcessingData] = useState<ProcessingResponseDTO | null>(null);
  const [localCacheBytes, setLocalCacheBytes] = useState<number>(() => estimateLocalStorageBytes());

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const res = await authFetch('/api/chats/history');
      if (res.ok) {
        const data = (await res.json()) as HistoryResponseDTO;
        setHistoryData(data);
      }
    } catch {
      // Keep UI calm
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  const loadProcessing = useCallback(async () => {
    setProcessingLoading(true);
    try {
      const res = await authFetch('/api/chats/processing');
      if (res.ok) {
        const data = (await res.json()) as ProcessingResponseDTO;
        setProcessingData(data);
      }
    } catch {
      // Keep UI calm
    } finally {
      setProcessingLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    if (activeTab === 'processing' && !processingData && !processingLoading) {
      void loadProcessing();
    }
  }, [activeTab, processingData, processingLoading, loadProcessing]);

  const handleExportFullBackup = async () => {
    setExportingBackup(true);
    try {
      const res = await authFetch('/api/backup/export');
      if (!res.ok) {
        onNotify('Gagal membuat cadangan obrolan.');
        return;
      }
      const blob = await res.blob();
      const stamp = new Date().toISOString().slice(0, 10);
      triggerFileDownload(blob, `obrol-backup-${stamp}.json`);
      const nowIso = new Date().toISOString();
      setLastBackupAt(nowIso);
      try {
        localStorage.setItem(LAST_BACKUP_STORAGE_KEY, nowIso);
      } catch {
        // ignore storage quota errors
      }
      onNotify('Cadangan obrolan berhasil diunduh.');
    } catch {
      onNotify('Gagal mengunduh cadangan obrolan.');
    } finally {
      setExportingBackup(false);
    }
  };

  const handleExportTranscript = async (roomId?: number, label?: string) => {
    setExportingTranscript(true);
    try {
      const qs = roomId ? `?roomId=${encodeURIComponent(String(roomId))}` : '';
      const res = await authFetch(`/api/chats/transcript${qs}`);
      if (!res.ok) {
        onNotify('Gagal mengekspor transkrip obrolan.');
        return;
      }
      const blob = await res.blob();
      const safeName = (label ?? 'semua-obrolan').toLowerCase().replace(/[^a-z0-9_-]+/g, '-');
      triggerFileDownload(blob, `obrol-transkrip-${safeName}.txt`);
      onNotify('Transkrip .txt berhasil diunduh.');
    } catch {
      onNotify('Gagal mengekspor transkrip.');
    } finally {
      setExportingTranscript(false);
    }
  };

  const handleFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setImportResult(null);
    setTransferError(null);
    setParsedBackup(null);

    if (file.size > 5 * 1024 * 1024) {
      setTransferError('Ukuran file maksimal 5 MB.');
      return;
    }

    try {
      const text = await file.text();
      const raw = JSON.parse(text) as unknown;
      const validated = validateBackupPayload(raw);
      if (!validated.ok) {
        setTransferError(validated.error);
        return;
      }
      setParsedBackup(validated.data);
      setTransferFileName(file.name);
    } catch {
      setTransferError('File tidak dapat dibaca sebagai JSON yang valid.');
    }
  };

  const handleConfirmImport = async () => {
    if (!parsedBackup) return;
    setImporting(true);
    setTransferError(null);
    try {
      const res = await authFetch('/api/chats/transfer/import', {
        method: 'POST',
        body: JSON.stringify({ backup: parsedBackup }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        importedRooms?: number;
        importedMessages?: number;
        skippedDuplicates?: number;
        primaryRoomId?: number | null;
      };
      if (!res.ok || !data.ok) {
        setTransferError(data.error || 'Gagal mengimpor cadangan obrolan.');
        return;
      }
      setImportResult({
        importedRooms: data.importedRooms ?? 0,
        importedMessages: data.importedMessages ?? 0,
        skippedDuplicates: data.skippedDuplicates ?? 0,
        primaryRoomId: data.primaryRoomId ?? null,
      });
      onNotify(`Transfer selesai: ${data.importedMessages ?? 0} pesan dipulihkan.`);
      onRoomsUpdated?.();
      void loadHistory();
      if (processingData) void loadProcessing();
    } catch {
      setTransferError('Koneksi terputus saat mengimpor cadangan.');
    } finally {
      setImporting(false);
    }
  };

  const handleCopyTransferSummary = async () => {
    if (!parsedBackup) return;
    try {
      await navigator.clipboard.writeText(buildTransferSummaryText(parsedBackup));
      setCopiedSummary(true);
      onNotify('Ringkasan transfer disalin.');
      setTimeout(() => setCopiedSummary(false), 1800);
    } catch {
      onNotify('Tidak dapat menyalin ke papan klip.');
    }
  };

  const handleConfirmClearHistory = async () => {
    if (!clearConfirm) return;
    setClearingHistory(true);
    try {
      const res = await authFetch('/api/chats/history/clear', {
        method: 'POST',
        body: JSON.stringify({
          scope: clearConfirm.scope,
          roomId: clearConfirm.roomId,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; hiddenCount?: number; error?: string };
      if (!res.ok || !data.ok) {
        onNotify(data.error || 'Gagal membersihkan riwayat.');
        return;
      }
      onNotify(
        data.hiddenCount && data.hiddenCount > 0
          ? `${data.hiddenCount} pesan dibersihkan dari tampilan Anda.`
          : 'Riwayat sudah bersih.',
      );
      setClearConfirm(null);
      onRoomsUpdated?.();
      void loadHistory();
      if (processingData) void loadProcessing();
    } catch {
      onNotify('Gagal membersihkan riwayat.');
    } finally {
      setClearingHistory(false);
    }
  };

  const handleDownloadProcessingReport = () => {
    if (!processingData) return;
    const text = buildProcessingReportText(processingData);
    triggerFileDownload(
      new Blob([text], { type: 'text/plain; charset=utf-8' }),
      `obrol-laporan-pemrosesan-${new Date().toISOString().slice(0, 10)}.txt`,
    );
    onNotify('Laporan pemrosesan diunduh.');
  };

  const handleOptimizeLocalCache = () => {
    const removed = clearObrolDraftCache();
    setLocalCacheBytes(estimateLocalStorageBytes());
    onNotify(removed > 0 ? `Optimasi selesai: ${removed} cache draft dihapus.` : 'Cache lokal sudah optimal.');
  };

  const filteredHistory = useMemo(() => {
    const list = historyData?.rooms ?? [];
    const q = historySearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        r.latestSnippet.toLowerCase().includes(q),
    );
  }, [historyData, historySearch]);

  const maxHourCount = useMemo(() => {
    if (!processingData) return 1;
    return Math.max(1, ...processingData.hourlyActivity.map((h) => h.count));
  }, [processingData]);

  const tabs: Array<{ key: DataTab; label: string; icon: typeof DatabaseBackup }> = [
    { key: 'backup', label: 'Cadangkan', icon: DatabaseBackup },
    { key: 'transfer', label: 'Transfer', icon: ArrowRightLeft },
    { key: 'history', label: 'Riwayat', icon: History },
    { key: 'processing', label: 'Pemrosesan', icon: Cpu },
  ];

  return (
    <div className="ios-grouped-card overflow-hidden">
      {/* Header + Segmented Tabs */}
      <div className="px-4 pt-3.5 pb-3 border-b border-black/[0.06] dark:border-white/[0.08] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <div className="text-[15px] font-semibold text-black dark:text-white">
              Pusat Data Obrolan
            </div>
            <div className="text-[12px] text-[#8E8E93]">
              Cadangkan, transfer antar perangkat, riwayat, &amp; analisis pesan
            </div>
          </div>
          {historyData && (
            <span className="shrink-0 rounded-full bg-black/[0.05] dark:bg-white/[0.08] px-2.5 py-1 text-[11px] font-mono tabular-nums text-[#6D6D72] dark:text-[#AEAEB2]">
              {historyData.summary.totalMessages} pesan
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 rounded-[12px] bg-[#767680]/12 dark:bg-[#2C2C2E] p-1">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex h-8 items-center justify-center gap-1.5 rounded-[9px] px-2 text-[12px] font-medium transition-all cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-[#48484A] text-black dark:text-white shadow-xs font-semibold'
                    : 'text-[#6D6D72] dark:text-[#AEAEB2] hover:text-black dark:hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Body */}
      <div className="p-4">
        {/* 1. CADANGKAN OBROLAN */}
        {activeTab === 'backup' && (
          <div className="space-y-3.5">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-[12px] bg-black/[0.03] dark:bg-white/[0.05] p-3 text-center">
                <div className="text-[18px] font-bold font-mono tabular-nums text-black dark:text-white">
                  {historyData?.summary.roomCount ?? 0}
                </div>
                <div className="text-[11px] text-[#8E8E93]">Ruang</div>
              </div>
              <div className="rounded-[12px] bg-black/[0.03] dark:bg-white/[0.05] p-3 text-center">
                <div className="text-[18px] font-bold font-mono tabular-nums text-black dark:text-white">
                  {historyData?.summary.totalMessages ?? 0}
                </div>
                <div className="text-[11px] text-[#8E8E93]">Pesan</div>
              </div>
              <div className="rounded-[12px] bg-black/[0.03] dark:bg-white/[0.05] p-3 text-center">
                <div className="text-[18px] font-bold font-mono tabular-nums text-black dark:text-white">
                  {historyData?.summary.totalMedia ?? 0}
                </div>
                <div className="text-[11px] text-[#8E8E93]">Media</div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 rounded-[12px] border border-black/[0.06] dark:border-white/[0.08] px-3.5 py-2.5 text-[12px]">
              <span className="inline-flex items-center gap-1.5 text-[#6D6D72] dark:text-[#AEAEB2]">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                Cadangan terakhir
              </span>
              <span className="font-medium text-black dark:text-white tabular-nums">
                {lastBackupAt ? new Date(lastBackupAt).toLocaleString('id-ID') : 'Belum pernah'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={exportingBackup}
                onClick={() => void handleExportFullBackup()}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-[12px] ios-accent-bg px-4 text-[13px] font-semibold text-white shadow-sm transition-opacity hover:opacity-95 disabled:opacity-60 cursor-pointer"
              >
                {exportingBackup ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                Cadangkan JSON Lengkap
              </button>
              <button
                type="button"
                disabled={exportingTranscript}
                onClick={() => void handleExportTranscript()}
                className="inline-flex h-10 items-center justify-center gap-2 rounded-[12px] bg-[#767680]/12 dark:bg-[#2C2C2E] px-4 text-[13px] font-semibold text-black dark:text-white hover:bg-[#767680]/20 disabled:opacity-60 cursor-pointer"
              >
                {exportingTranscript ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <FileText className="h-4 w-4" />
                )}
                Unduh Transkrip (.txt)
              </button>
            </div>

            <p className="text-[11.5px] leading-relaxed text-[#8E8E93]">
              File JSON mencakup seluruh ruang obrolan, pesan yang terlihat, pengaturan, pesan berbintang, dan riwayat panggilan sehingga siap dipulihkan lewat tab <strong className="text-black dark:text-white">Transfer</strong>.
            </p>
          </div>
        )}

        {/* 2. TRANSFER OBROLAN */}
        {activeTab === 'transfer' && (
          <div className="space-y-3.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={(e) => void handleFileSelected(e)}
              className="hidden"
            />

            <div className="rounded-[14px] border border-dashed border-black/15 dark:border-white/20 bg-black/[0.02] dark:bg-white/[0.03] p-4 text-center space-y-2.5">
              <div className="mx-auto inline-flex h-10 w-10 items-center justify-center rounded-full ios-accent-soft ios-accent-text">
                <Upload className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <div className="text-[13.5px] font-semibold text-black dark:text-white">
                  Impor &amp; Pulihkan File Cadangan
                </div>
                <p className="mt-0.5 text-[11.5px] text-[#8E8E93]">
                  Pilih file <span className="font-mono">.json</span> hasil cadangan Obrol untuk dipulihkan ke ruang arsip pribadi (bebas duplikat).
                </p>
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full ios-accent-bg px-4 text-[12.5px] font-semibold text-white cursor-pointer hover:opacity-95"
              >
                <ArchiveRestore className="h-3.5 w-3.5" />
                Pilih File JSON
              </button>
            </div>

            {transferError && (
              <div className="flex items-start gap-2 rounded-[12px] bg-[#FF3B30]/10 px-3 py-2.5 text-[12px] text-[#D70015] dark:text-[#FF6961]">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{transferError}</span>
              </div>
            )}

            {parsedBackup && (
              <div className="rounded-[14px] border border-black/[0.08] dark:border-white/[0.1] bg-white dark:bg-[#1C1C1E] p-3.5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-black dark:text-white truncate">
                      {transferFileName}
                    </div>
                    <div className="text-[11.5px] text-[#8E8E93] tabular-nums">
                      {parsedBackup.rooms.length} ruang · {parsedBackup.totalMessages} pesan · v{parsedBackup.version}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setParsedBackup(null);
                      setImportResult(null);
                    }}
                    aria-label="Hapus file pratinjau"
                    className="rounded-full p-1 text-[#8E8E93] hover:bg-black/[0.05] dark:hover:bg-white/[0.1] cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {parsedBackup.rooms.slice(0, 6).map((r, idx) => (
                    <span
                      key={`${r.name}-${idx}`}
                      className="inline-flex items-center gap-1 rounded-full bg-black/[0.05] dark:bg-white/[0.08] px-2.5 py-0.5 text-[11px] text-[#3C3C43] dark:text-[#EBEBF5]"
                    >
                      {r.name}
                      <span className="font-mono text-[#8E8E93]">{r.messages.length}</span>
                    </span>
                  ))}
                  {parsedBackup.rooms.length > 6 && (
                    <span className="rounded-full px-2 py-0.5 text-[11px] text-[#8E8E93]">
                      +{parsedBackup.rooms.length - 6} lainnya
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={importing}
                    onClick={() => void handleConfirmImport()}
                    className="inline-flex h-9 flex-1 min-w-[140px] items-center justify-center gap-1.5 rounded-[10px] ios-accent-bg px-3.5 text-[12.5px] font-semibold text-white cursor-pointer disabled:opacity-60"
                  >
                    {importing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                    Impor ke Obrol
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyTransferSummary()}
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[10px] bg-[#767680]/12 dark:bg-[#2C2C2E] px-3 text-[12px] font-medium text-black dark:text-white cursor-pointer hover:bg-[#767680]/20"
                  >
                    {copiedSummary ? <Check className="h-3.5 w-3.5 text-[#34C759]" /> : <Copy className="h-3.5 w-3.5" />}
                    Salin Ringkasan
                  </button>
                </div>
              </div>
            )}

            {importResult && (
              <div className="rounded-[12px] bg-[#34C759]/12 px-3.5 py-3 text-[12.5px] text-[#1D7A36] dark:text-[#30D158] space-y-2">
                <div className="font-semibold flex items-center gap-1.5">
                  <Check className="h-4 w-4" />
                  Transfer Berhasil Dipulihkan
                </div>
                <div className="text-[12px] tabular-nums">
                  {importResult.importedRooms} ruang arsip diproses · {importResult.importedMessages} pesan baru diimpor · {importResult.skippedDuplicates} duplikat dilewati.
                </div>
                {importResult.primaryRoomId && onJumpToRoom && (
                  <button
                    type="button"
                    onClick={() => onJumpToRoom(importResult.primaryRoomId!)}
                    className="inline-flex items-center gap-1 rounded-full bg-[#34C759] px-3 py-1 text-[11.5px] font-semibold text-white cursor-pointer"
                  >
                    Buka Ruang Arsip
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {/* 3. RIWAYAT OBROLAN */}
        {activeTab === 'history' && (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#8E8E93]" />
                <input
                  type="text"
                  value={historySearch}
                  onChange={(e) => setHistorySearch(e.target.value)}
                  placeholder="Cari riwayat ruang atau cuplikan pesan..."
                  className="h-9 w-full rounded-[10px] bg-[#767680]/12 dark:bg-[#2C2C2E] pl-8 pr-3 text-[12.5px] text-black dark:text-white placeholder:text-[#8E8E93] focus:outline-none focus:ring-2 ios-accent-ring"
                />
              </div>
              <button
                type="button"
                onClick={() => void loadHistory()}
                aria-label="Segarkan riwayat"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[#767680]/12 dark:bg-[#2C2C2E] text-[#6D6D72] dark:text-[#AEAEB2] cursor-pointer hover:text-black dark:hover:text-white"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${historyLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>

            {historyLoading && !historyData ? (
              <div className="flex items-center justify-center gap-2 py-8 text-[12.5px] text-[#8E8E93]">
                <Loader2 className="h-4 w-4 animate-spin" /> Memuat riwayat obrolan...
              </div>
            ) : filteredHistory.length === 0 ? (
              <div className="py-8 text-center text-[12.5px] text-[#8E8E93]">
                Belum ada riwayat obrolan yang cocok.
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto chat-scrollbar space-y-2 pr-0.5">
                {filteredHistory.map((room) => (
                  <div
                    key={room.roomId}
                    className="rounded-[12px] border border-black/[0.06] dark:border-white/[0.08] p-3 flex flex-col gap-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-[13.5px] font-semibold text-black dark:text-white truncate">
                            {room.name}
                          </span>
                          <span className="shrink-0 rounded-full bg-black/[0.05] dark:bg-white/[0.08] px-1.5 py-0.5 text-[10px] font-mono tabular-nums text-[#6D6D72] dark:text-[#AEAEB2]">
                            {room.messageCount} pesan
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11.5px] text-[#8E8E93] truncate">
                          {room.latestSnippet
                            ? `${room.latestSender ? `${room.latestSender}: ` : ''}${room.latestSnippet}`
                            : 'Belum ada pesan terlihat'}
                        </p>
                      </div>
                      {room.latestMessageAt && (
                        <span className="shrink-0 text-[10.5px] font-mono tabular-nums text-[#8E8E93]">
                          {formatRoomTimestamp(room.latestMessageAt)}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-black/[0.04] dark:border-white/[0.06]">
                      <span className="text-[10.5px] text-[#8E8E93] tabular-nums">
                        {room.mediaCount} media · {formatFileSize(room.estimatedBytes)}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {onJumpToRoom && (
                          <button
                            type="button"
                            onClick={() => onJumpToRoom(room.roomId)}
                            className="h-7 rounded-full ios-accent-soft ios-accent-text px-2.5 text-[11px] font-semibold cursor-pointer"
                          >
                            Buka
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleExportTranscript(room.roomId, room.slug)}
                          aria-label={`Ekspor transkrip ${room.name}`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-black/[0.05] dark:bg-white/[0.08] text-[#6D6D72] dark:text-[#AEAEB2] cursor-pointer hover:text-black dark:hover:text-white"
                        >
                          <Download className="h-3 w-3" />
                        </button>
                        {room.messageCount > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setClearConfirm({
                                scope: 'room',
                                roomId: room.roomId,
                                roomName: room.name,
                              })
                            }
                            aria-label={`Bersihkan riwayat ${room.name}`}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#FF3B30]/10 text-[#FF3B30] cursor-pointer hover:bg-[#FF3B30]/20"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Inline clear confirmation banner (never window.confirm) */}
            {clearConfirm && (
              <div className="rounded-[12px] border border-[#FF3B30]/30 bg-[#FF3B30]/8 p-3 space-y-2.5">
                <div className="text-[12.5px] font-semibold text-[#D70015] dark:text-[#FF6961]">
                  {clearConfirm.scope === 'all'
                    ? 'Bersihkan semua riwayat obrolan Anda?'
                    : `Bersihkan riwayat "${clearConfirm.roomName}"?`}
                </div>
                <p className="text-[11.5px] text-[#6D6D72] dark:text-[#AEAEB2]">
                  Pesan hanya disembunyikan dari tampilan akun Anda dan tidak menghapus pesan di perangkat lawan bicara.
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={clearingHistory}
                    onClick={() => void handleConfirmClearHistory()}
                    className="inline-flex h-8 items-center justify-center gap-1.5 rounded-full bg-[#FF3B30] px-3.5 text-[12px] font-semibold text-white cursor-pointer disabled:opacity-60"
                  >
                    {clearingHistory && <Loader2 className="h-3 w-3 animate-spin" />}
                    Ya, Bersihkan
                  </button>
                  <button
                    type="button"
                    disabled={clearingHistory}
                    onClick={() => setClearConfirm(null)}
                    className="inline-flex h-8 items-center justify-center rounded-full bg-black/[0.06] dark:bg-white/[0.1] px-3.5 text-[12px] font-medium text-black dark:text-white cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              </div>
            )}

            {historyData && historyData.summary.totalMessages > 0 && !clearConfirm && (
              <button
                type="button"
                onClick={() => setClearConfirm({ scope: 'all' })}
                className="flex w-full items-center justify-center gap-1.5 rounded-[10px] border border-[#FF3B30]/25 py-2 text-[12px] font-semibold text-[#FF3B30] hover:bg-[#FF3B30]/8 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Bersihkan Semua Riwayat Saya
              </button>
            )}
          </div>
        )}

        {/* 4. PEMROSESAN OBROLAN */}
        {activeTab === 'processing' && (
          <div className="space-y-4">
            {processingLoading && !processingData ? (
              <div className="flex items-center justify-center gap-2 py-8 text-[12.5px] text-[#8E8E93]">
                <Loader2 className="h-4 w-4 animate-spin" /> Memproses pesan obrolan...
              </div>
            ) : processingData ? (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {[
                    { label: 'Total Kata', value: processingData.totalWords, icon: MessageSquare },
                    { label: 'Tautan Unik', value: processingData.totalLinks, icon: Link2 },
                    { label: 'Media', value: processingData.totalMedia, icon: ImageIcon },
                    { label: 'Jumlah Emoji', value: processingData.totalEmojis, icon: Sparkles },
                    { label: 'Duplikat', value: processingData.duplicateCount, icon: Copy },
                    {
                      label: 'Jam Teraktif',
                      value: processingData.busiestHour ? processingData.busiestHour.label : '-',
                      icon: Clock,
                    },
                  ].map((stat) => {
                    const StatIcon = stat.icon;
                    return (
                      <div
                        key={stat.label}
                        className="rounded-[12px] bg-black/[0.03] dark:bg-white/[0.05] p-3"
                      >
                        <div className="flex items-center justify-between text-[#8E8E93]">
                          <span className="text-[11px]">{stat.label}</span>
                          <StatIcon className="h-3.5 w-3.5" aria-hidden="true" />
                        </div>
                        <div className="mt-1 text-[17px] font-bold font-mono tabular-nums text-black dark:text-white">
                          {stat.value}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Mini 24-hour activity sparkbar */}
                <div className="rounded-[12px] border border-black/[0.06] dark:border-white/[0.08] p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-black dark:text-white">
                      <BarChart3 className="h-3.5 w-3.5 ios-accent-text" />
                      Pola Jam Aktif (24 Jam)
                    </span>
                    <span className="text-[11px] text-[#8E8E93] tabular-nums">
                      Rata-rata {processingData.averageWordsPerMessage} kata/pesan
                    </span>
                  </div>
                  <div className="flex items-end gap-[3px] h-14 pt-1">
                    {processingData.hourlyActivity.map((h) => {
                      const pct = h.count === 0 ? 6 : Math.max(14, Math.round((h.count / maxHourCount) * 100));
                      return (
                        <div
                          key={h.hour}
                          title={`${h.label}: ${h.count} pesan`}
                          className={`flex-1 rounded-t-[3px] transition-all ${
                            h.count > 0 ? 'ios-accent-bg opacity-85' : 'bg-black/[0.08] dark:bg-white/[0.1]'
                          }`}
                          style={{ height: `${pct}%` }}
                        />
                      );
                    })}
                  </div>
                  <div className="flex justify-between text-[10px] font-mono text-[#8E8E93]">
                    <span>00:00</span>
                    <span>12:00</span>
                    <span>23:00</span>
                  </div>
                </div>

                {/* Top Words */}
                {processingData.topWords.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[12px] font-semibold text-black dark:text-white">
                      Kata Paling Sering Muncul
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {processingData.topWords.map((item) => (
                        <span
                          key={item.word}
                          className="inline-flex items-center gap-1 rounded-full ios-accent-soft px-2.5 py-1 text-[11.5px] font-medium ios-accent-text"
                        >
                          {item.word}
                          <span className="font-mono text-[10px] opacity-75">{item.count}×</span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Safe Extracted Links */}
                {processingData.extractedLinks.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[12px] font-semibold text-black dark:text-white">
                      Tautan yang Diekstrak ({processingData.totalLinks})
                    </div>
                    <div className="max-h-36 overflow-y-auto chat-scrollbar space-y-1.5">
                      {processingData.extractedLinks.map((link) => (
                        <a
                          key={link.url}
                          href={link.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center justify-between gap-2 rounded-[10px] border border-black/[0.06] dark:border-white/[0.08] px-3 py-2 text-[12px] hover:bg-black/[0.03] dark:hover:bg-white/[0.05]"
                        >
                          <div className="min-w-0">
                            <div className="font-medium ios-accent-text truncate">{link.domain}</div>
                            <div className="text-[10.5px] text-[#8E8E93] truncate">
                              {link.roomName} · {link.senderName}
                            </div>
                          </div>
                          <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#8E8E93]" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {/* Actions */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadProcessingReport}
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[10px] ios-accent-bg px-3.5 text-[12.5px] font-semibold text-white cursor-pointer hover:opacity-95"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    Unduh Laporan (.txt)
                  </button>
                  <button
                    type="button"
                    onClick={handleOptimizeLocalCache}
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[10px] bg-[#767680]/12 dark:bg-[#2C2C2E] px-3.5 text-[12.5px] font-medium text-black dark:text-white cursor-pointer hover:bg-[#767680]/20"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    Optimasi Cache ({formatFileSize(localCacheBytes)})
                  </button>
                </div>

                <div className="flex items-center justify-between text-[11px] text-[#8E8E93]">
                  <span>Diproses: {new Date(processingData.processedAt).toLocaleTimeString('id-ID')}</span>
                  <button
                    type="button"
                    onClick={() => void loadProcessing()}
                    className="inline-flex items-center gap-1 ios-accent-text font-medium cursor-pointer"
                  >
                    <RefreshCw className={`h-3 w-3 ${processingLoading ? 'animate-spin' : ''}`} />
                    Proses Ulang
                  </button>
                </div>
              </>
            ) : (
              <div className="py-6 text-center text-[12.5px] text-[#8E8E93]">
                Gagal memuat hasil pemrosesan.{' '}
                <button
                  type="button"
                  onClick={() => void loadProcessing()}
                  className="ios-accent-text font-semibold cursor-pointer"
                >
                  Coba lagi
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
