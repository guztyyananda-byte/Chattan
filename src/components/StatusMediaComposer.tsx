import { useEffect, useRef, useState, type DragEvent } from 'react';
import {
  CheckCircle2,
  Film,
  Gauge,
  ImagePlus,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  UploadCloud,
  Video,
} from 'lucide-react';
import type { StatusMediaMeta } from '../utils/musicUrl';
import {
  MAX_STATUS_PHOTO_BYTES,
  MAX_STATUS_VIDEO_BYTES,
  STATUS_FILTER_OPTIONS,
  formatFpsLabel,
  formatMediaBytes,
  formatVideoDuration,
  getFilterCss,
  getResolutionTier,
  isAllowedStatusImageMime,
  isAllowedStatusVideoMime,
  type StatusMediaFilter,
  type StatusQualityPreset,
} from '../utils/statusMedia';

export interface StatusMediaInspection {
  width?: number;
  height?: number;
  fps?: number;
  durationSec?: number;
  fileSizeBytes: number;
  resolutionLabel?: string;
}

export interface StatusMediaComposerProps {
  mode: 'image' | 'video';
  isEn: boolean;
  file: File | null;
  caption: string;
  qualityPreset: StatusQualityPreset;
  filter: StatusMediaFilter;
  uploadProgress: { loaded: number; total: number; percent: number } | null;
  onSelectFile: (file: File | null, meta: StatusMediaInspection | null) => void;
  onCaptionChange: (value: string) => void;
  onQualityChange: (preset: StatusQualityPreset) => void;
  onFilterChange: (filter: StatusMediaFilter) => void;
  onError: (msg: string | null) => void;
}

async function inspectImageFile(file: File): Promise<StatusMediaInspection> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal membaca gambar'));
      el.src = url;
    });
    const width = img.naturalWidth || undefined;
    const height = img.naturalHeight || undefined;
    const resolutionLabel = getResolutionTier(width, height) || undefined;
    return {
      width,
      height,
      fileSizeBytes: file.size,
      resolutionLabel,
    };
  } catch {
    return { fileSizeBytes: file.size };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function estimateVideoFps(videoEl: HTMLVideoElement): Promise<number | undefined> {
  const rvfc = (
    videoEl as HTMLVideoElement & {
      requestVideoFrameCallback?: (cb: (now: number, meta: { mediaTime: number; presentedFrames: number }) => void) => number;
    }
  ).requestVideoFrameCallback;
  if (typeof rvfc !== 'function') return undefined;

  return new Promise<number | undefined>((resolve) => {
    let resolved = false;
    let firstMediaTime = -1;
    let firstFrames = -1;
    const prevMuted = videoEl.muted;
    videoEl.muted = true;

    const finish = (fps?: number) => {
      if (resolved) return;
      resolved = true;
      try {
        videoEl.pause();
        videoEl.currentTime = 0;
      } catch {
        // ignore
      }
      videoEl.muted = prevMuted;
      resolve(fps);
    };

    const timeout = window.setTimeout(() => finish(undefined), 950);

    const onFrame = (_now: number, meta: { mediaTime: number; presentedFrames: number }) => {
      if (resolved) return;
      if (firstMediaTime < 0) {
        firstMediaTime = meta.mediaTime;
        firstFrames = meta.presentedFrames;
      } else {
        const dt = meta.mediaTime - firstMediaTime;
        const df = meta.presentedFrames - firstFrames;
        if (dt >= 0.25 && df >= 4) {
          window.clearTimeout(timeout);
          const est = df / dt;
          finish(Number.isFinite(est) && est > 1 && est <= 240 ? Math.round(est) : undefined);
          return;
        }
      }
      rvfc.call(videoEl, onFrame);
    };

    rvfc.call(videoEl, onFrame);
    void videoEl.play().catch(() => {
      window.clearTimeout(timeout);
      finish(undefined);
    });
  });
}

async function inspectVideoFile(file: File): Promise<StatusMediaInspection> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'metadata';
  video.playsInline = true;
  video.muted = true;
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('timeout')), 5000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('bad video'));
      };
      video.src = url;
    });
    const width = video.videoWidth || undefined;
    const height = video.videoHeight || undefined;
    const durationSec =
      Number.isFinite(video.duration) && video.duration > 0 ? video.duration : undefined;
    const resolutionLabel = getResolutionTier(width, height) || undefined;
    const fps = await estimateVideoFps(video);
    return {
      width,
      height,
      fps,
      durationSec,
      fileSizeBytes: file.size,
      resolutionLabel,
    };
  } catch {
    return { fileSizeBytes: file.size };
  } finally {
    video.src = '';
    URL.revokeObjectURL(url);
  }
}

export async function processImageForUpload(
  file: File,
  preset: StatusQualityPreset,
  filterKey: StatusMediaFilter,
): Promise<{ blob: Blob; mime: string; width?: number; height?: number }> {
  if (preset === 'original' && filterKey === 'none') {
    return { blob: file, mime: file.type || 'image/jpeg' };
  }
  if (preset === 'original' && file.type === 'image/gif') {
    return { blob: file, mime: file.type };
  }

  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gagal memproses gambar.'));
      el.src = url;
    });
    const srcW = img.naturalWidth;
    const srcH = img.naturalHeight;
    const maxEdge = preset === 'fhd1080' ? 1920 : 3840;
    const scale = Math.min(1, maxEdge / Math.max(srcW, srcH));
    const targetW = Math.max(1, Math.round(srcW * scale));
    const targetH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { blob: file, mime: file.type || 'image/jpeg' };
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    const cssFilter = getFilterCss(filterKey);
    if (cssFilter !== 'none') {
      ctx.filter = cssFilter;
    }
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const outMime = file.type === 'image/png' && preset === 'original' ? 'image/png' : 'image/webp';
    const quality = preset === 'fhd1080' ? 0.86 : 0.93;
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), outMime, quality),
    );
    if (!blob) return { blob: file, mime: file.type || 'image/jpeg' };
    return { blob, mime: blob.type || outMime, width: targetW, height: targetH };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function ResolutionBadge({
  media,
  compact = false,
}: {
  media?: StatusMediaMeta;
  compact?: boolean;
}) {
  if (!media?.resolutionLabel && !media?.fps) return null;
  const is4k = media.resolutionLabel === '4K';
  const is2k = media.resolutionLabel === '2K';
  const fpsLabel = formatFpsLabel(media.fps);
  const isHighFps = (media.fps ?? 0) >= 55;

  return (
    <span className="inline-flex items-center gap-1 flex-wrap">
      {media.resolutionLabel && (
        <span
          className={`inline-flex items-center gap-0.5 rounded-full font-extrabold tracking-wide backdrop-blur-md shadow-xs ${
            compact ? 'px-1.5 py-0.5 text-[9px]' : 'px-2 py-0.5 text-[10px]'
          } ${
            is4k
              ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-black'
              : is2k
                ? 'bg-emerald-500/90 text-white'
                : 'bg-black/55 text-white border border-white/20'
          }`}
        >
          {is4k ? '4K UHD' : media.resolutionLabel}
        </span>
      )}
      {fpsLabel && (
        <span
          className={`inline-flex items-center rounded-full font-bold tracking-wide backdrop-blur-md shadow-xs ${
            compact ? 'px-1.5 py-0.5 text-[9px]' : 'px-2 py-0.5 text-[10px]'
          } ${
            isHighFps
              ? 'bg-gradient-to-r from-cyan-400 to-sky-500 text-slate-950'
              : 'bg-black/55 text-white/95 border border-white/20'
          }`}
        >
          {fpsLabel}
        </span>
      )}
    </span>
  );
}

export function StatusMediaComposer({
  mode,
  isEn,
  file,
  caption,
  qualityPreset,
  filter,
  uploadProgress,
  onSelectFile,
  onCaptionChange,
  onQualityChange,
  onFilterChange,
  onError,
}: StatusMediaComposerProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [meta, setMeta] = useState<StatusMediaInspection | null>(null);

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null);
      setMeta(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreviewUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  const maxBytes = mode === 'video' ? MAX_STATUS_VIDEO_BYTES : MAX_STATUS_PHOTO_BYTES;
  const maxLabel = mode === 'video' ? '9 GB' : '25 MB';
  const cssFilter = getFilterCss(filter);

  const handlePickedFile = async (picked: File | null | undefined) => {
    if (!picked) return;
    onError(null);
    if (mode === 'image') {
      if (!isAllowedStatusImageMime(picked.type)) {
        onError(
          isEn
            ? 'Unsupported photo format. Use JPG, PNG, WebP, GIF, or AVIF.'
            : 'Format foto tidak didukung. Gunakan JPG, PNG, WebP, GIF, atau AVIF.',
        );
        return;
      }
      if (picked.size > MAX_STATUS_PHOTO_BYTES) {
        onError(
          isEn
            ? `Photo size exceeds ${maxLabel}.`
            : `Ukuran foto melebihi batas maksimal ${maxLabel}.`,
        );
        return;
      }
    } else {
      if (!isAllowedStatusVideoMime(picked.type)) {
        onError(
          isEn
            ? 'Unsupported video format. Use MP4, WebM, MOV, or M4V.'
            : 'Format video tidak didukung. Gunakan MP4, WebM, MOV, atau M4V.',
        );
        return;
      }
      if (picked.size > MAX_STATUS_VIDEO_BYTES) {
        onError(
          isEn
            ? `Video size exceeds ${maxLabel}.`
            : `Ukuran video melebihi batas maksimal ${maxLabel}.`,
        );
        return;
      }
    }

    setInspecting(true);
    const inspected =
      mode === 'video' ? await inspectVideoFile(picked) : await inspectImageFile(picked);
    setInspecting(false);
    setMeta(inspected);
    onSelectFile(picked, inspected);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    void handlePickedFile(e.dataTransfer.files?.[0]);
  };

  const aspectText =
    meta?.width && meta?.height
      ? meta.width >= meta.height
        ? isEn
          ? 'Landscape'
          : 'Lanskap'
        : isEn
          ? 'Portrait'
          : 'Potret'
      : null;

  return (
    <div className="space-y-3">
      <input
        ref={inputRef}
        type="file"
        accept={
          mode === 'video'
            ? 'video/mp4,video/webm,video/quicktime,video/x-m4v'
            : 'image/jpeg,image/png,image/webp,image/gif,image/avif'
        }
        className="hidden"
        onChange={(e) => {
          void handlePickedFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {!file ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          onClick={() => inputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              inputRef.current?.click();
            }
          }}
          className={`group relative overflow-hidden rounded-[22px] border-2 border-dashed p-6 sm:p-8 text-center transition-all cursor-pointer ${
            dragging
              ? 'border-amber-400 bg-amber-500/10 scale-[1.01]'
              : 'border-black/15 dark:border-white/15 bg-gradient-to-br from-slate-900/[0.03] via-sky-500/[0.04] to-amber-500/[0.04] dark:from-white/[0.04] dark:via-sky-500/[0.06] dark:to-amber-500/[0.06] hover:border-[var(--ios-accent)]/60'
          }`}
        >
          <div className="mx-auto mb-3 inline-flex h-14 w-14 items-center justify-center rounded-[18px] bg-gradient-to-br from-amber-400/20 via-rose-500/15 to-sky-500/20 text-black dark:text-white shadow-inner group-hover:scale-105 transition-transform">
            {mode === 'video' ? (
              <Film className="h-7 w-7 text-rose-500" />
            ) : (
              <ImagePlus className="h-7 w-7 text-emerald-500" />
            )}
          </div>

          <div className="flex items-center justify-center gap-1.5 mb-2">
            <span className="inline-flex items-center rounded-full bg-gradient-to-r from-amber-400 to-orange-500 px-2 py-0.5 text-[10px] font-extrabold text-black tracking-wide">
              4K UHD
            </span>
            {mode === 'video' && (
              <span className="inline-flex items-center rounded-full bg-gradient-to-r from-cyan-400 to-sky-500 px-2 py-0.5 text-[10px] font-extrabold text-slate-950 tracking-wide">
                60 FPS
              </span>
            )}
            <span className="inline-flex items-center rounded-full bg-black/[0.07] dark:bg-white/[0.1] px-2 py-0.5 text-[10px] font-semibold text-[#6D6D72] dark:text-[#AEAEB2]">
              {isEn ? `Max ${maxLabel}` : `Maks ${maxLabel}`}
            </span>
          </div>

          <p className="text-[14px] font-bold text-black dark:text-white">
            {mode === 'video'
              ? isEn
                ? 'Drop or choose 4K 60fps video'
                : 'Tarik atau pilih video 4K 60 FPS'
              : isEn
                ? 'Drop or choose ultra-sharp 4K photo'
                : 'Tarik atau pilih foto 4K ultra jernih'}
          </p>
          <p className="mt-1 text-[11.5px] text-[#8E8E93] max-w-xs mx-auto">
            {mode === 'video'
              ? isEn
                ? 'MP4, WebM, MOV, M4V · streamed in original quality with smooth scrubbing'
                : 'MP4, WebM, MOV, M4V · diputar lancar dengan streaming kualitas asli'
              : isEn
                ? 'JPG, PNG, WebP, GIF, AVIF · keep native 4K resolution untouched'
                : 'JPG, PNG, WebP, GIF, AVIF · menjaga ketajaman asli hingga 4K'}
          </p>

          <div className="mt-3.5 inline-flex items-center gap-1.5 rounded-full ios-accent-bg px-4 py-1.5 text-[12px] font-semibold text-white shadow-sm">
            <UploadCloud className="h-3.5 w-3.5" />
            {isEn ? 'Browse File' : 'Pilih dari Perangkat'}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Cinematic Media Preview Stage */}
          <div className="relative overflow-hidden rounded-[22px] bg-[#09090B] border border-white/10 shadow-xl">
            {previewUrl &&
              (mode === 'video' ? (
                <video
                  src={previewUrl}
                  controls
                  playsInline
                  style={{ filter: cssFilter }}
                  className="max-h-[340px] w-full object-contain bg-black block"
                />
              ) : (
                <img
                  src={previewUrl}
                  alt={file.name}
                  style={{ filter: cssFilter }}
                  className="max-h-[340px] w-full object-contain bg-black block"
                />
              ))}

            {/* Top Floating Quality & Metadata Pills */}
            <div className="pointer-events-none absolute top-2.5 left-2.5 right-2.5 flex items-start justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {inspecting ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-black/70 backdrop-blur-md px-2.5 py-1 text-[10.5px] font-semibold text-white border border-white/15">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    {isEn ? 'Reading specs...' : 'Membaca resolusi...'}
                  </span>
                ) : (
                  <ResolutionBadge
                    media={{
                      resolutionLabel: meta?.resolutionLabel,
                      fps: meta?.fps,
                    }}
                  />
                )}
                {meta?.width && meta?.height && (
                  <span className="inline-flex items-center rounded-full bg-black/65 backdrop-blur-md px-2 py-0.5 text-[10px] font-mono font-semibold text-white/95 border border-white/15">
                    {meta.width}×{meta.height}
                  </span>
                )}
                {typeof meta?.durationSec === 'number' && (
                  <span className="inline-flex items-center rounded-full bg-black/65 backdrop-blur-md px-2 py-0.5 text-[10px] font-mono font-semibold text-white/95 border border-white/15">
                    {formatVideoDuration(meta.durationSec)}
                  </span>
                )}
              </div>

              <div className="pointer-events-auto flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  title={isEn ? 'Replace file' : 'Ganti media'}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/65 backdrop-blur-md text-white hover:bg-black/85 border border-white/15 cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMeta(null);
                    onSelectFile(null, null);
                  }}
                  title={isEn ? 'Remove file' : 'Hapus media'}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-red-600/80 backdrop-blur-md text-white hover:bg-red-600 border border-white/15 cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Bottom Info Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 bg-gradient-to-t from-black/90 via-black/70 to-black/40 px-3.5 py-2 text-[11px] text-white/85">
              <div className="flex items-center gap-1.5 min-w-0">
                {mode === 'video' ? (
                  <Video className="h-3.5 w-3.5 text-rose-400 shrink-0" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-amber-300 shrink-0" />
                )}
                <span className="truncate font-medium max-w-[190px] sm:max-w-[260px]">
                  {file.name}
                </span>
              </div>
              <div className="flex items-center gap-2 font-mono text-[10.5px] text-white/75 shrink-0">
                {aspectText && <span>{aspectText}</span>}
                <span>{formatMediaBytes(file.size)}</span>
              </div>
            </div>
          </div>

          {/* Filter Strip */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#8E8E93]">
              <SlidersHorizontal className="h-3 w-3" />
              {isEn ? 'Visual Look' : 'Tampilan Warna'}
            </div>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {STATUS_FILTER_OPTIONS.map((opt) => {
                const active = filter === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => onFilterChange(opt.key)}
                    className={`shrink-0 rounded-full px-3 py-1 text-[11.5px] font-semibold transition-all cursor-pointer ${
                      active
                        ? 'ios-accent-bg text-white shadow-xs'
                        : 'bg-black/[0.06] dark:bg-white/[0.08] text-[#6D6D72] dark:text-[#AEAEB2] hover:bg-black/[0.1] dark:hover:bg-white/[0.14]'
                    }`}
                  >
                    {isEn ? opt.labelEn : opt.labelId}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quality Mode Selector */}
          {mode === 'image' ? (
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#8E8E93]">
                <Gauge className="h-3 w-3" />
                {isEn ? 'Upload Quality' : 'Kualitas Unggahan'}
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    {
                      key: 'original',
                      title: isEn ? 'Original 4K' : 'Asli 4K',
                      sub: isEn ? 'Zero recompress' : 'Tanpa kompresi',
                    },
                    {
                      key: 'uhd4k',
                      title: isEn ? '4K Optimize' : 'Optimasi 4K',
                      sub: isEn ? 'Max 3840px' : 'Maks 3840px',
                    },
                    {
                      key: 'fhd1080',
                      title: 'FHD 1080p',
                      sub: isEn ? 'Faster upload' : 'Lebih ringan',
                    },
                  ] as const
                ).map((item) => {
                  const active = qualityPreset === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => onQualityChange(item.key)}
                      className={`rounded-[12px] p-2 text-left transition-all cursor-pointer border ${
                        active
                          ? 'border-[var(--ios-accent)] ios-accent-soft'
                          : 'border-black/[0.07] dark:border-white/[0.08] bg-black/[0.025] dark:bg-white/[0.04]'
                      }`}
                    >
                      <div
                        className={`text-[11.5px] font-bold ${
                          active ? 'ios-accent-text' : 'text-black dark:text-white'
                        }`}
                      >
                        {item.title}
                      </div>
                      <div className="text-[10px] text-[#8E8E93]">{item.sub}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="flex items-start gap-2.5 rounded-[14px] border border-cyan-500/25 bg-cyan-500/10 px-3 py-2.5 text-[11.5px] text-cyan-950 dark:text-cyan-100">
              <CheckCircle2 className="h-4 w-4 text-cyan-600 dark:text-cyan-400 shrink-0 mt-0.5" />
              <div className="leading-snug">
                <span className="font-bold">
                  {isEn ? 'Native 4K / 60 FPS preserved.' : 'Kualitas asli 4K / 60 FPS dipertahankan.'}
                </span>{' '}
                {isEn
                  ? 'Uploaded via raw binary stream (up to 9 GB) and played with Range streaming.'
                  : 'Diunggah langsung tanpa kompresi ulang (maks. 9 GB) dan diputar mulus dengan streaming.'}
              </div>
            </div>
          )}

          {/* Upload Progress Bar */}
          {uploadProgress && (
            <div className="space-y-1.5 rounded-[14px] bg-black/[0.04] dark:bg-white/[0.06] p-3">
              <div className="flex items-center justify-between text-[11.5px] font-semibold">
                <span className="inline-flex items-center gap-1.5 text-black dark:text-white">
                  <Loader2 className="h-3.5 w-3.5 animate-spin ios-accent-text" />
                  {isEn ? 'Uploading in full quality...' : 'Mengunggah kualitas tinggi...'}
                </span>
                <span className="font-mono tabular-nums ios-accent-text">
                  {uploadProgress.percent}%
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-400 via-sky-500 to-cyan-400 transition-all duration-150"
                  style={{ width: `${Math.min(100, Math.max(4, uploadProgress.percent))}%` }}
                />
              </div>
              <div className="text-[10.5px] font-mono text-[#8E8E93] text-right">
                {formatMediaBytes(uploadProgress.loaded)} / {formatMediaBytes(uploadProgress.total)}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Caption input */}
      <input
        value={caption}
        onChange={(e) => onCaptionChange(e.target.value)}
        placeholder={
          mode === 'video'
            ? isEn
              ? 'Add video caption (optional)...'
              : 'Tambah keterangan video (opsional)...'
            : isEn
              ? 'Add photo caption (optional)...'
              : 'Tambah keterangan foto (opsional)...'
        }
        className="w-full h-10 rounded-[12px] bg-[#E5E5EA]/70 dark:bg-[#2C2C2E] px-3.5 text-sm text-black dark:text-white placeholder:text-[#8E8E93] outline-none focus:ring-2 ios-accent-ring"
      />
    </div>
  );
}
