import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react';
import { Download, Loader2, Mic, Pause, Play } from 'lucide-react';
import { authFetch } from '../lib/firebase';
import { formatCallDuration } from '../utils/chatLogic';
import {
  DEFAULT_WAVEFORM_BARS,
  PLAYBACK_SPEEDS,
  computeDisplayedTime,
  computeSeekRatio,
  extractWaveformPeaks,
  formatPlaybackSpeed,
  generateFallbackWaveform,
  getPlayedBarCount,
  persistPlaybackSpeed,
  readStoredPlaybackSpeed,
  type PlaybackSpeed,
} from '../utils/voiceWaveform';

interface VoiceNotePlayerProps {
  messageId: number;
  isMine: boolean;
}

const VOICE_PLAY_EVENT = 'obrol:voice-note-play';

export function VoiceNotePlayer({ messageId, isMine }: VoiceNotePlayerProps) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [peaks, setPeaks] = useState<number[]>(() =>
    generateFallbackWaveform(messageId, DEFAULT_WAVEFORM_BARS),
  );
  const [loading, setLoading] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState<PlaybackSpeed>(() =>
    typeof window !== 'undefined' ? readStoredPlaybackSpeed(window.localStorage) : 1,
  );
  const [failed, setFailed] = useState(false);
  const [pulsePhase, setPulsePhase] = useState(0);

  const audioRef = useRef<HTMLAudioElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const isDraggingRef = useRef(false);

  // Fetch audio attachment and decode real PCM waveform peaks when supported.
  useEffect(() => {
    let active = true;
    let url: string | null = null;
    setPeaks(generateFallbackWaveform(messageId, DEFAULT_WAVEFORM_BARS));
    setLoading(true);
    setFailed(false);

    const load = async () => {
      try {
        const res = await authFetch(`/api/attachments/${messageId}`);
        if (!res.ok) throw new Error('Audio fetch failed');
        const blob = await res.blob();
        if (!active) return;

        url = URL.createObjectURL(blob);
        setBlobUrl(url);

        // Decode audio asynchronously so playback UI is ready immediately.
        const AudioCtxCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtxCtor) {
          const arrayBuffer = await blob.arrayBuffer();
          if (!active) return;
          const ctx = new AudioCtxCtor();
          try {
            const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
            if (active && decoded.length > 0) {
              const ch0 = decoded.getChannelData(0);
              setPeaks(extractWaveformPeaks(ch0, DEFAULT_WAVEFORM_BARS));
              if (Number.isFinite(decoded.duration) && decoded.duration > 0) {
                setDuration((prev) => (prev > 0 ? prev : decoded.duration));
              }
            }
          } catch {
            // Keep deterministic fallback contour if decoder does not support this container.
          } finally {
            void ctx.close().catch(() => undefined);
          }
        }
      } catch {
        if (active) setFailed(true);
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [messageId]);

  // Keep playbackRate synced with selected speed and re-apply if the element reloads.
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = speed;
    }
  }, [speed, blobUrl]);

  // Pause this player if another voice note starts playing.
  useEffect(() => {
    const onOtherPlay = (ev: Event) => {
      const otherId = (ev as CustomEvent<number>).detail;
      if (otherId !== messageId && audioRef.current && !audioRef.current.paused) {
        audioRef.current.pause();
      }
    };
    window.addEventListener(VOICE_PLAY_EVENT, onOtherPlay);
    return () => window.removeEventListener(VOICE_PLAY_EVENT, onOtherPlay);
  }, [messageId]);

  // Smooth live reactive bar motion and playhead updates while playing.
  useEffect(() => {
    if (!playing) return;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let rafId = 0;
    let lastTick = 0;

    const tick = (now: number) => {
      const el = audioRef.current;
      if (el && !isDraggingRef.current) {
        setCurrentTime(el.currentTime || 0);
      }
      if (!prefersReducedMotion && now - lastTick >= 75) {
        lastTick = now;
        setPulsePhase((p) => (p + 1) % 1000);
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playing]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el || !blobUrl) return;
    if (playing) {
      el.pause();
      return;
    }
    el.playbackRate = speed;
    window.dispatchEvent(new CustomEvent(VOICE_PLAY_EVENT, { detail: messageId }));
    void el.play().catch(() => {
      setPlaying(false);
    });
  };

  const selectSpeed = (next: PlaybackSpeed) => {
    setSpeed(next);
    persistPlaybackSpeed(next, typeof window !== 'undefined' ? window.localStorage : null);
    if (audioRef.current) {
      audioRef.current.playbackRate = next;
    }
  };

  const handleDownloadAudio = () => {
    if (!blobUrl) return;
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = `pesan-suara-${messageId}.webm`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const seekByClientX = useCallback(
    (clientX: number) => {
      const track = trackRef.current;
      const el = audioRef.current;
      if (!track || !el || duration <= 0) return;
      const rect = track.getBoundingClientRect();
      const ratio = computeSeekRatio(clientX, rect.left, rect.width);
      const nextTime = ratio * duration;
      el.currentTime = nextTime;
      setCurrentTime(nextTime);
    },
    [duration],
  );

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!blobUrl || duration <= 0) return;
    isDraggingRef.current = true;
    setScrubbing(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic events without active pointer
    }
    seekByClientX(e.clientX);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    seekByClientX(e.clientX);
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    setScrubbing(false);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
  };

  const handleSliderKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const el = audioRef.current;
    if (!el || duration <= 0) return;
    const step = Math.max(1, duration * 0.05);
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = Math.min(duration, el.currentTime + step);
      el.currentTime = next;
      setCurrentTime(next);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const next = Math.max(0, el.currentTime - step);
      el.currentTime = next;
      setCurrentTime(next);
    }
  };

  const progressRatio = duration > 0 ? Math.max(0, Math.min(1, currentTime / duration)) : 0;
  const playedBars = useMemo(
    () => getPlayedBarCount(progressRatio, peaks.length),
    [peaks.length, progressRatio],
  );
  const displayedTime = computeDisplayedTime(playing, currentTime, duration);
  const playheadIdx = Math.min(peaks.length - 1, Math.max(0, playedBars - 1));

  return (
    <div
      data-testid="voice-note-player"
      data-playback-speed={speed}
      className={`mb-1 rounded-[16px] px-2.5 py-2 min-w-[238px] max-w-[300px] ${
        isMine
          ? 'bg-black/15 text-white'
          : 'bg-white/75 dark:bg-white/[0.08] text-black dark:text-white border border-black/[0.06] dark:border-white/[0.08]'
      }`}
    >
      {blobUrl && (
        <audio
          ref={audioRef}
          src={blobUrl}
          preload="metadata"
          onPlay={(e) => {
            e.currentTarget.playbackRate = speed;
            setPlaying(true);
          }}
          onPause={() => setPlaying(false)}
          onEnded={() => {
            setPlaying(false);
            setCurrentTime(0);
          }}
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (Number.isFinite(d) && d > 0) setDuration(d);
            e.currentTarget.playbackRate = speed;
          }}
          onTimeUpdate={(e) => {
            if (!isDraggingRef.current) {
              setCurrentTime(e.currentTarget.currentTime || 0);
            }
          }}
        />
      )}

      <div className="flex items-center gap-2.5">
        <button
          type="button"
          disabled={loading || failed || !blobUrl}
          onClick={togglePlay}
          aria-label={playing ? 'Jeda pesan suara' : 'Putar pesan suara'}
          className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-all active:scale-95 cursor-pointer disabled:opacity-50 shadow-xs ${
            isMine ? 'bg-white ios-accent-text' : 'ios-accent-bg text-white'
          } ${playing ? (isMine ? 'ring-2 ring-white/55' : 'ring-2 ring-teal-500/35') : ''}`}
        >
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : playing ? (
            <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
          ) : (
            <Play className="h-4 w-4 translate-x-0.5 fill-current" aria-hidden="true" />
          )}
        </button>

        {/* Interactive real-time audio waveform scrubber */}
        <div
          ref={trackRef}
          role="slider"
          tabIndex={0}
          aria-label="Posisi putar pesan suara"
          aria-valuemin={0}
          aria-valuemax={Math.max(1, Math.round(duration))}
          aria-valuenow={Math.round(currentTime)}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onKeyDown={handleSliderKeyDown}
          className={`relative flex h-9 flex-1 min-w-0 items-center justify-between gap-[2px] cursor-pointer touch-none select-none focus:outline-none focus-visible:ring-2 rounded-md ${
            isMine ? 'focus-visible:ring-white/80' : 'focus-visible:ring-[#007AFF]/70'
          }`}
        >
          {peaks.map((peak, idx) => {
            const isPlayed = idx < playedBars;
            const distanceFromHead = Math.abs(idx - playheadIdx);
            const isNearHead = playing && distanceFromHead <= 2;
            const liveBoost = isNearHead
              ? 0.85 + 0.3 * Math.abs(Math.sin(pulsePhase * 0.55 + idx * 0.9))
              : 1;
            const heightPct = Math.round(Math.max(16, Math.min(100, peak * 100)));

            return (
              <span
                key={idx}
                aria-hidden="true"
                className={`block w-[3px] flex-1 max-w-[4px] rounded-full transition-colors duration-100 ${
                  isMine
                    ? isPlayed
                      ? 'bg-white'
                      : 'bg-white/35'
                    : isPlayed
                      ? 'ios-accent-bg'
                      : 'bg-black/20 dark:bg-white/25'
                }`}
                style={{
                  height: `${heightPct}%`,
                  transform: `scaleY(${(isNearHead ? liveBoost : scrubbing && distanceFromHead === 0 ? 1.18 : 1).toFixed(3)})`,
                  transition: isNearHead ? 'transform 85ms ease-out' : 'transform 160ms ease-out, background-color 120ms ease',
                }}
              />
            );
          })}
        </div>
      </div>

      {/* Footer: duration + explicit 1x / 1.5x / 2x speed selector */}
      <div className="mt-2 flex items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1 text-[10.5px] font-mono tabular-nums whitespace-nowrap ${
            isMine ? 'text-white/85' : 'text-[#6D6D72] dark:text-[#AEAEB2]'
          }`}
        >
          <Mic className="h-3 w-3 shrink-0" aria-hidden="true" />
          {failed ? 'Gagal memuat' : formatCallDuration(displayedTime)}
        </span>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={!blobUrl}
            onClick={handleDownloadAudio}
            aria-label="Unduh pesan suara"
            title="Unduh pesan suara"
            className={`inline-flex h-5.5 w-5.5 items-center justify-center rounded-full transition-colors cursor-pointer disabled:opacity-40 ${
              isMine
                ? 'bg-black/20 text-white/85 hover:text-white hover:bg-black/30'
                : 'bg-black/[0.06] dark:bg-white/[0.1] text-[#6D6D72] dark:text-[#AEAEB2] hover:text-black dark:hover:text-white'
            }`}
          >
            <Download className="h-3 w-3" aria-hidden="true" />
          </button>

          <div
            role="group"
            aria-label="Kecepatan putar pesan suara"
            className={`inline-flex items-center gap-0.5 rounded-full p-0.5 ${
              isMine ? 'bg-black/20' : 'bg-black/[0.06] dark:bg-white/[0.1]'
            }`}
          >
            {PLAYBACK_SPEEDS.map((opt) => {
              const active = speed === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  aria-pressed={active}
                  aria-label={`Kecepatan ${formatPlaybackSpeed(opt)}`}
                  onClick={() => selectSpeed(opt)}
                  className={`min-w-[30px] rounded-full px-1.5 py-0.5 text-[10px] font-semibold font-mono tabular-nums transition-all cursor-pointer whitespace-nowrap ${
                    active
                      ? isMine
                        ? 'bg-white text-black shadow-xs'
                        : 'ios-accent-bg text-white shadow-xs'
                      : isMine
                        ? 'text-white/80 hover:text-white hover:bg-white/10'
                        : 'text-[#6D6D72] dark:text-[#AEAEB2] hover:text-black dark:hover:text-white'
                  }`}
                >
                  {formatPlaybackSpeed(opt)}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
