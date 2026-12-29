import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_WAVEFORM_BARS,
  PLAYBACK_SPEEDS,
  VOICE_SPEED_STORAGE_KEY,
  computeDisplayedTime,
  computeSeekRatio,
  extractWaveformPeaks,
  formatPlaybackSpeed,
  generateFallbackWaveform,
  getPlayedBarCount,
  isValidPlaybackSpeed,
  nextPlaybackSpeed,
  persistPlaybackSpeed,
  pushRollingBar,
  readStoredPlaybackSpeed,
  sampleLiveLevel,
} from './voiceWaveform';

test('playback speed constants, validation, cycling, and formatting', () => {
  assert.deepEqual([...PLAYBACK_SPEEDS], [1, 1.5, 2]);
  assert.equal(isValidPlaybackSpeed(1), true);
  assert.equal(isValidPlaybackSpeed(1.5), true);
  assert.equal(isValidPlaybackSpeed(2), true);
  assert.equal(isValidPlaybackSpeed(1.25), false);
  assert.equal(isValidPlaybackSpeed('1.5'), false);

  assert.equal(nextPlaybackSpeed(1), 1.5);
  assert.equal(nextPlaybackSpeed(1.5), 2);
  assert.equal(nextPlaybackSpeed(2), 1);

  assert.equal(formatPlaybackSpeed(1), '1x');
  assert.equal(formatPlaybackSpeed(1.5), '1.5x');
  assert.equal(formatPlaybackSpeed(2), '2x');
});

test('playback speed persistence handles valid, invalid, and missing storage', () => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };

  assert.equal(readStoredPlaybackSpeed(mockStorage), 1);
  persistPlaybackSpeed(1.5, mockStorage);
  assert.equal(store.get(VOICE_SPEED_STORAGE_KEY), '1.5');
  assert.equal(readStoredPlaybackSpeed(mockStorage), 1.5);

  store.set(VOICE_SPEED_STORAGE_KEY, '3.0');
  assert.equal(readStoredPlaybackSpeed(mockStorage), 1);
  assert.equal(readStoredPlaybackSpeed(null), 1);
});

test('extractWaveformPeaks normalizes speech energy and guards empty/silent inputs', () => {
  const empty = extractWaveformPeaks([], 12);
  assert.equal(empty.length, 12);
  assert.ok(empty.every((v) => v >= 0.12 && v <= 1));

  const silent = extractWaveformPeaks(new Float32Array(200), 10);
  assert.equal(silent.length, 10);
  assert.ok(silent.every((v) => v === 0.16));

  const signal = new Float32Array(400);
  for (let i = 0; i < 200; i++) signal[i] = 0.25 * Math.sin(i * 0.2);
  for (let i = 200; i < 400; i++) signal[i] = 0.9 * Math.sin(i * 0.2);

  const peaks = extractWaveformPeaks(signal, 8);
  assert.equal(peaks.length, 8);
  assert.ok(peaks.every((v) => v >= 0.12 && v <= 1));
  assert.ok(peaks[6] > peaks[1], 'louder second half should produce taller bars');
  assert.equal(Math.max(...peaks), 1);
});

test('generateFallbackWaveform is deterministic and bounded', () => {
  const a = generateFallbackWaveform(42);
  const b = generateFallbackWaveform(42);
  const c = generateFallbackWaveform(43);

  assert.equal(a.length, DEFAULT_WAVEFORM_BARS);
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  assert.ok(a.every((v) => v >= 0.14 && v <= 0.96));
});

test('sampleLiveLevel and pushRollingBar track real-time levels safely', () => {
  assert.equal(sampleLiveLevel([]), 0.08);
  assert.equal(sampleLiveLevel([0, 0, 0, 0]), 0.08);

  const loud = sampleLiveLevel([220, 200, 180, 160, 120, 80]);
  const soft = sampleLiveLevel([20, 15, 10, 5, 0, 0]);
  assert.ok(loud > soft);
  assert.ok(loud <= 1 && soft >= 0.08);

  let bars: number[] = [];
  for (let i = 0; i < 10; i++) {
    bars = pushRollingBar(bars, i / 10, 5);
  }
  assert.equal(bars.length, 5);
  assert.ok(bars.every((v) => v >= 0.08 && v <= 1));
  assert.equal(bars[4], 0.9);
});

test('computeSeekRatio, getPlayedBarCount, and computeDisplayedTime handle edge cases', () => {
  assert.equal(computeSeekRatio(50, 0, 100), 0.5);
  assert.equal(computeSeekRatio(-20, 0, 100), 0);
  assert.equal(computeSeekRatio(250, 0, 100), 1);
  assert.equal(computeSeekRatio(50, 0, 0), 0);

  assert.equal(getPlayedBarCount(0, 36), 0);
  assert.equal(getPlayedBarCount(0.5, 36), 18);
  assert.equal(getPlayedBarCount(1, 36), 36);
  assert.equal(getPlayedBarCount(0.01, 36), 1);

  assert.equal(computeDisplayedTime(true, 4.2, 12), 4.2);
  assert.equal(computeDisplayedTime(false, 0, 12), 12);
  assert.equal(computeDisplayedTime(false, 4.2, 12), 4.2);
  assert.equal(computeDisplayedTime(false, 11.98, 12), 12);
});
