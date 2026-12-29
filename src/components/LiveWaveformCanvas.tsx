import { useEffect, useRef } from 'react';
import { RECORDING_WAVEFORM_BARS, pushRollingBar, sampleLiveLevel } from '../utils/voiceWaveform';

interface LiveWaveformCanvasProps {
  analyser: AnalyserNode | null;
  active: boolean;
  barCount?: number;
  className?: string;
}

/**
 * Renders a smooth, HiDPI rolling live audio waveform driven directly by a Web Audio AnalyserNode.
 */
export function LiveWaveformCanvas({
  analyser,
  active,
  barCount = RECORDING_WAVEFORM_BARS,
  className = '',
}: LiveWaveformCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const barsRef = useRef<number[]>(Array.from({ length: barCount }, () => 0.12));

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    barsRef.current = Array.from({ length: barCount }, () => 0.12);
    const freqBins = analyser ? new Uint8Array(analyser.frequencyBinCount) : null;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let lastSampleAt = 0;
    let phase = 0;

    const resizeAndDraw = (now: number) => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cssW = Math.max(60, Math.round(rect.width));
      const cssH = Math.max(20, Math.round(rect.height));

      if (canvas.width !== cssW * dpr || canvas.height !== cssH * dpr) {
        canvas.width = cssW * dpr;
        canvas.height = cssH * dpr;
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);

      // Push a new amplitude bar ~18 times/sec so the waveform scrolls legibly like a voice memo.
      if (now - lastSampleAt >= 55) {
        lastSampleAt = now;
        phase += 0.42;
        let level = 0.14;
        if (analyser && freqBins) {
          analyser.getByteFrequencyData(freqBins);
          level = sampleLiveLevel(freqBins);
        } else if (!prefersReducedMotion) {
          level = 0.18 + Math.abs(Math.sin(phase)) * 0.35;
        }
        barsRef.current = pushRollingBar(barsRef.current, level, barCount);
      }

      const bars = barsRef.current;
      const gap = 2.5;
      const barWidth = Math.max(2, (cssW - gap * (barCount - 1)) / barCount);
      const totalWidth = barWidth * barCount + gap * (barCount - 1);
      const startX = (cssW - totalWidth) / 2;
      const centerY = cssH / 2;
      const maxBarH = cssH - 4;
      const isDark = document.documentElement.classList.contains('dark');

      for (let i = 0; i < bars.length; i++) {
        const amp = bars[i] ?? 0.12;
        const barH = Math.max(3, amp * maxBarH);
        const x = startX + i * (barWidth + gap);
        const y = centerY - barH / 2;
        const recency = (i + 1) / bars.length;

        ctx.fillStyle = isDark
          ? `rgba(255, 69, 58, ${0.38 + recency * 0.62})`
          : `rgba(255, 59, 48, ${0.35 + recency * 0.65})`;

        ctx.beginPath();
        const r = Math.min(barWidth / 2, barH / 2);
        if (typeof ctx.roundRect === 'function') {
          ctx.roundRect(x, y, barWidth, barH, r);
        } else {
          ctx.rect(x, y, barWidth, barH);
        }
        ctx.fill();
      }

      if (!prefersReducedMotion) {
        rafId = window.requestAnimationFrame(resizeAndDraw);
      }
    };

    rafId = window.requestAnimationFrame(resizeAndDraw);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [active, analyser, barCount]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="live-recording-waveform"
      aria-label="Visualisasi gelombang suara langsung"
      className={`block h-7 w-full min-w-[72px] ${className}`}
    />
  );
}
