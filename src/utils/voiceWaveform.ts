export const PLAYBACK_SPEEDS = [1, 1.5, 2] as const;
export type PlaybackSpeed = (typeof PLAYBACK_SPEEDS)[number];

export const DEFAULT_WAVEFORM_BARS = 36;
export const RECORDING_WAVEFORM_BARS = 40;
export const VOICE_SPEED_STORAGE_KEY = 'obrol_voice_speed';

export function isValidPlaybackSpeed(value: unknown): value is PlaybackSpeed {
  return value === 1 || value === 1.5 || value === 2;
}

export function formatPlaybackSpeed(speed: PlaybackSpeed): string {
  return `${speed}x`;
}

export function nextPlaybackSpeed(current: PlaybackSpeed): PlaybackSpeed {
  const idx = PLAYBACK_SPEEDS.indexOf(current);
  return PLAYBACK_SPEEDS[(idx + 1) % PLAYBACK_SPEEDS.length];
}

export function readStoredPlaybackSpeed(storage?: Pick<Storage, 'getItem'> | null): PlaybackSpeed {
  try {
    const raw = storage?.getItem(VOICE_SPEED_STORAGE_KEY);
    if (!raw) return 1;
    const parsed = Number(raw);
    return isValidPlaybackSpeed(parsed) ? parsed : 1;
  } catch {
    return 1;
  }
}

export function persistPlaybackSpeed(
  speed: PlaybackSpeed,
  storage?: Pick<Storage, 'setItem'> | null,
): void {
  try {
    storage?.setItem(VOICE_SPEED_STORAGE_KEY, String(speed));
  } catch {
    // ignore storage errors
  }
}

/**
 * Extracts normalized waveform bar heights in [0.12, 1.0] from decoded PCM audio samples.
 */
export function extractWaveformPeaks(
  samples: ArrayLike<number>,
  barCount: number = DEFAULT_WAVEFORM_BARS,
): number[] {
  const count = Math.max(1, Math.floor(barCount));
  const length = samples.length;
  if (length === 0) {
    return Array.from({ length: count }, () => 0.16);
  }

  const blockSize = Math.max(1, Math.floor(length / count));
  const rawLevels: number[] = [];
  let maxLevel = 0;

  for (let i = 0; i < count; i++) {
    const start = Math.min(length - 1, Math.floor((i * length) / count));
    const end = Math.min(length, Math.max(start + 1, start + blockSize));
    let sumSquares = 0;
    let peak = 0;
    let n = 0;

    for (let j = start; j < end; j++) {
      const value = Math.abs(Number(samples[j]) || 0);
      if (!Number.isFinite(value)) continue;
      sumSquares += value * value;
      if (value > peak) peak = value;
      n++;
    }

    const rms = n > 0 ? Math.sqrt(sumSquares / n) : 0;
    // Blend RMS energy with peak so speech transients remain visible and natural.
    const combined = rms * 0.65 + peak * 0.35;
    rawLevels.push(combined);
    if (combined > maxLevel) maxLevel = combined;
  }

  if (maxLevel <= 0.0001) {
    return Array.from({ length: count }, () => 0.16);
  }

  return rawLevels.map((level) => {
    const normalized = Math.pow(level / maxLevel, 0.85);
    return Number((0.12 + normalized * 0.88).toFixed(3));
  });
}

/**
 * Generates a deterministic speech-like waveform contour when PCM decoding is unavailable.
 */
export function generateFallbackWaveform(
  seed: number,
  barCount: number = DEFAULT_WAVEFORM_BARS,
): number[] {
  const count = Math.max(1, Math.floor(barCount));
  let state = (Math.abs(Math.floor(seed)) * 2654435761) >>> 0 || 123456789;
  const bars: number[] = [];

  for (let i = 0; i < count; i++) {
    state = (1664525 * state + 1013904223) >>> 0;
    const rand = state / 0xffffffff;
    const phase = (i / Math.max(1, count - 1)) * Math.PI;
    const envelope = 0.45 + 0.55 * Math.sin(phase);
    const cadence = 0.65 + 0.35 * Math.sin(i * 0.72 + (seed % 7));
    const value = Math.max(0.14, Math.min(0.96, (0.2 + rand * 0.8) * envelope * cadence));
    bars.push(Number(value.toFixed(3)));
  }

  return bars;
}

/**
 * Converts Web Audio frequency byte bins (0..255) into a single live bar amplitude in [0.08, 1.0].
 */
export function sampleLiveLevel(bins: ArrayLike<number>): number {
  const len = bins.length;
  if (len === 0) return 0.08;

  // Focus on lower/mid bins where human speech carries the most energy.
  const activeBins = Math.max(1, Math.floor(len * 0.65));
  let weightedSum = 0;
  let peak = 0;

  for (let i = 0; i < activeBins; i++) {
    const v = Math.max(0, Math.min(255, Number(bins[i]) || 0)) / 255;
    weightedSum += v;
    if (v > peak) peak = v;
  }

  const avg = weightedSum / activeBins;
  const blended = Math.min(1, avg * 1.1 + peak * 0.45);
  return Number((0.08 + Math.pow(blended, 0.85) * 0.92).toFixed(3));
}

export function pushRollingBar(
  history: number[],
  nextLevel: number,
  maxBars: number = RECORDING_WAVEFORM_BARS,
): number[] {
  const clamped = Math.max(0.08, Math.min(1, Number.isFinite(nextLevel) ? nextLevel : 0.08));
  const limit = Math.max(1, Math.floor(maxBars));
  const next = [...history, clamped];
  return next.length > limit ? next.slice(next.length - limit) : next;
}

export function computeSeekRatio(clientX: number, rectLeft: number, rectWidth: number): number {
  if (!Number.isFinite(rectWidth) || rectWidth <= 0) return 0;
  const raw = (clientX - rectLeft) / rectWidth;
  if (!Number.isFinite(raw)) return 0;
  return Math.max(0, Math.min(1, raw));
}

export function getPlayedBarCount(progressRatio: number, totalBars: number): number {
  if (totalBars <= 0) return 0;
  const clamped = Math.max(0, Math.min(1, Number.isFinite(progressRatio) ? progressRatio : 0));
  if (clamped === 0) return 0;
  if (clamped === 1) return totalBars;
  return Math.max(1, Math.round(clamped * totalBars));
}

export function computeDisplayedTime(
  playing: boolean,
  currentTime: number,
  duration: number,
): number {
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const safeCurrent = Number.isFinite(currentTime) && currentTime > 0 ? currentTime : 0;
  if (playing) return safeCurrent;
  if (safeCurrent > 0.05 && (safeDuration === 0 || safeCurrent < safeDuration - 0.05)) {
    return safeCurrent;
  }
  return safeDuration;
}
