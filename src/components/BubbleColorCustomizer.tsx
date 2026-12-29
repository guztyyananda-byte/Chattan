import { useEffect } from 'react';
import { ArrowLeftRight, Check, Palette, RotateCcw, X } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import {
  BUBBLE_GRADIENT_PRESETS,
  DEFAULT_BUBBLE_GRADIENT,
  GRADIENT_ANGLES,
  buildBubbleGradientCss,
  getBubbleContrastRatio,
  getReadableTextColor,
  normalizeBubbleGradient,
  type BubbleGradientConfig,
  type GradientAngle,
} from '../utils/bubbleThemes';
import {
  getIosBubbleShapeClass,
  getIosFontClass,
  type BubbleStyleKey,
  type FontScaleKey,
} from '../utils/iosPreferences';

interface BubbleColorCustomizerProps {
  value: BubbleGradientConfig;
  bubbleStyle: BubbleStyleKey;
  fontScale: FontScaleKey;
  accentHex: string;
  onChange: (next: BubbleGradientConfig) => void;
  variant?: 'modal' | 'inline';
  open?: boolean;
  onClose?: () => void;
}

export function BubbleColorCustomizer({
  value,
  bubbleStyle,
  fontScale,
  accentHex,
  onChange,
  variant = 'inline',
  open = true,
  onClose,
}: BubbleColorCustomizerProps) {
  const { language } = useLanguage();
  const isEn = language === 'en';
  const config = normalizeBubbleGradient(value);
  const gradientCss = buildBubbleGradientCss(config);
  const textColor = getReadableTextColor(config);
  const contrastRatio = getBubbleContrastRatio(config);
  const fontCls = getIosFontClass(fontScale);
  const sentBubbleStyle = gradientCss
    ? { background: gradientCss, color: textColor }
    : { backgroundColor: accentHex, color: '#FFFFFF' };

  useEffect(() => {
    if (variant !== 'modal' || !open || !onClose) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [variant, open, onClose]);

  if (variant === 'modal' && !open) return null;

  const isCustom = config.preset === 'custom';
  const activePresetLabel = isCustom
    ? isEn
      ? 'Custom Gradient'
      : 'Gradien Kustom'
    : BUBBLE_GRADIENT_PRESETS.find((p) => p.key === config.preset)?.label ?? 'Aksen Standar';

  const handleSelectPreset = (presetKey: (typeof BUBBLE_GRADIENT_PRESETS)[number]['key']) => {
    const preset = BUBBLE_GRADIENT_PRESETS.find((p) => p.key === presetKey);
    if (!preset) return;
    onChange({
      preset: preset.key,
      fromHex: preset.colors[0] ?? accentHex,
      toHex: preset.colors[1] ?? preset.colors[0] ?? config.toHex,
      angle: preset.angle,
    });
  };

  const handleColorChange = (field: 'fromHex' | 'toHex', hex: string) => {
    onChange({
      ...config,
      preset: 'custom',
      [field]: hex.toUpperCase(),
    });
  };

  const handleSwapColors = () => {
    const baseColors =
      config.preset === 'custom'
        ? [config.fromHex, config.toHex]
        : BUBBLE_GRADIENT_PRESETS.find((p) => p.key === config.preset)?.colors ?? [accentHex, '#06B6D4'];
    onChange({
      ...config,
      preset: 'custom',
      fromHex: (baseColors[baseColors.length - 1] || config.toHex).toUpperCase(),
      toHex: (baseColors[0] || config.fromHex).toUpperCase(),
    });
  };

  const handleAngleChange = (angle: GradientAngle) => {
    if (config.preset === 'solid') {
      onChange({
        preset: 'ocean',
        fromHex: '#007AFF',
        toHex: '#06B6D4',
        angle,
      });
      return;
    }
    onChange({ ...config, angle });
  };

  const content = (
    <div className="space-y-4">
      {/* Live Bubble Preview */}
      <div className="rounded-[14px] border border-black/[0.06] dark:border-white/[0.08] bg-[#F2F2F7] dark:bg-[#0A0A0C] p-3.5 space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-[#8E8E93] mb-1">
          <span>{isEn ? 'Live preview' : 'Pratinjau langsung'}</span>
          <span className="font-mono tabular-nums">
            {activePresetLabel} · {contrastRatio.toFixed(1)}:1
          </span>
        </div>
        <div
          className={`self-start max-w-[78%] bg-[#E9E9EB] dark:bg-[#262629] text-black dark:text-white ${getIosBubbleShapeClass(bubbleStyle, false, true, true)} ${fontCls}`}
        >
          {isEn ? 'How does the new bubble look?' : 'Gimana tampilan warna gelembung barunya?'}
        </div>
        <div className="flex flex-col items-end gap-1">
          <div
            data-testid="bubble-preview-sent"
            style={sentBubbleStyle}
            className={`max-w-[82%] shadow-xs transition-all duration-200 ${getIosBubbleShapeClass(bubbleStyle, true, true, false)} ${fontCls}`}
          >
            {isEn ? 'Super crisp gradient!' : 'Gradasi warnanya cakep banget!'}
          </div>
          <div
            style={sentBubbleStyle}
            className={`max-w-[68%] shadow-xs transition-all duration-200 ${getIosBubbleShapeClass(bubbleStyle, true, false, true)} ${fontCls}`}
          >
            {isEn ? 'Instant update across every chat.' : 'Langsung berubah di semua obrolan.'}
          </div>
        </div>
      </div>

      {/* Curated Gradient Preset Grid */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13px] font-semibold text-black dark:text-white">
            {isEn ? 'Gradient themes' : 'Tema gradien'}
          </span>
          <button
            type="button"
            onClick={() => onChange({ ...DEFAULT_BUBBLE_GRADIENT })}
            className="inline-flex items-center gap-1 text-[11.5px] font-medium ios-accent-text hover:opacity-80 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            {isEn ? 'Reset' : 'Reset'}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {BUBBLE_GRADIENT_PRESETS.map((preset) => {
            const active = config.preset === preset.key;
            const swatchBg =
              preset.key === 'solid'
                ? accentHex
                : `linear-gradient(${preset.angle}deg, ${preset.colors.join(', ')})`;

            return (
              <button
                key={preset.key}
                type="button"
                aria-pressed={active}
                onClick={() => handleSelectPreset(preset.key)}
                className={`group flex flex-col items-stretch gap-1.5 rounded-[12px] border p-2 text-left transition-all cursor-pointer ${
                  active
                    ? 'border-[var(--ios-accent)] bg-[var(--ios-accent-soft)] dark:bg-[var(--ios-accent-soft-dark)]'
                    : 'border-black/[0.08] dark:border-white/[0.1] bg-white/70 dark:bg-white/[0.03] hover:bg-black/[0.03] dark:hover:bg-white/[0.07]'
                }`}
              >
                <div
                  className="relative flex h-9 w-full items-center justify-end rounded-[8px] px-2 shadow-inner"
                  style={{ background: swatchBg }}
                >
                  {active && (
                    <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-white text-black shadow-sm">
                      <Check className="h-3 w-3 stroke-[3]" aria-hidden="true" />
                    </span>
                  )}
                </div>
                <span className="truncate text-[11.5px] font-medium text-black dark:text-white">
                  {preset.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Custom Gradient Builder */}
      <div className="space-y-2.5 pt-2 border-t border-black/[0.08] dark:border-white/[0.1]">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13px] font-semibold text-black dark:text-white">
            {isEn ? 'Custom gradient' : 'Gradien kustom'}
          </span>
          <span
            className={`text-[11px] font-medium ${
              contrastRatio >= 4.5
                ? 'text-emerald-700 dark:text-emerald-400'
                : 'text-amber-700 dark:text-amber-400'
            }`}
          >
            {contrastRatio >= 4.5
              ? isEn
                ? 'High legibility'
                : 'Kontras nyaman'
              : isEn
                ? 'Low contrast'
                : 'Kontras rendah'}
          </span>
        </div>

        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <label className="flex h-11 items-center gap-2.5 rounded-[11px] border border-black/[0.1] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] px-2.5 cursor-pointer hover:border-black/25 dark:hover:border-white/25 transition-colors">
            <input
              type="color"
              value={config.fromHex}
              onChange={(e) => handleColorChange('fromHex', e.target.value)}
              aria-label={isEn ? 'Start gradient color' : 'Warna awal gradien'}
              className="h-7 w-7 shrink-0 rounded-md border-0 bg-transparent p-0 cursor-pointer"
            />
            <div className="min-w-0">
              <div className="text-[10.5px] text-[#8E8E93] leading-tight">
                {isEn ? 'Start' : 'Awal'}
              </div>
              <div className="text-[12px] font-mono tabular-nums font-semibold text-black dark:text-white">
                {config.fromHex}
              </div>
            </div>
          </label>

          <button
            type="button"
            onClick={handleSwapColors}
            aria-label={isEn ? 'Swap gradient colors' : 'Tukar warna gradien'}
            title={isEn ? 'Swap colors' : 'Tukar warna'}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-black/[0.1] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] text-[#3C3C43] dark:text-[#EBEBF5] hover:bg-black/[0.04] dark:hover:bg-white/[0.08] cursor-pointer active:scale-95 transition-transform"
          >
            <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
          </button>

          <label className="flex h-11 items-center gap-2.5 rounded-[11px] border border-black/[0.1] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] px-2.5 cursor-pointer hover:border-black/25 dark:hover:border-white/25 transition-colors">
            <input
              type="color"
              value={config.toHex}
              onChange={(e) => handleColorChange('toHex', e.target.value)}
              aria-label={isEn ? 'End gradient color' : 'Warna akhir gradien'}
              className="h-7 w-7 shrink-0 rounded-md border-0 bg-transparent p-0 cursor-pointer"
            />
            <div className="min-w-0">
              <div className="text-[10.5px] text-[#8E8E93] leading-tight">
                {isEn ? 'End' : 'Akhir'}
              </div>
              <div className="text-[12px] font-mono tabular-nums font-semibold text-black dark:text-white">
                {config.toHex}
              </div>
            </div>
          </label>
        </div>

        {/* Gradient Direction / Angle */}
        <div className="flex items-center justify-between gap-2">
          <span className="text-[12px] text-[#6D6D72] dark:text-[#AEAEB2]">
            {isEn ? 'Direction' : 'Arah gradien'}
          </span>
          <div
            role="group"
            aria-label={isEn ? 'Gradient direction' : 'Arah gradien'}
            className="inline-flex items-center gap-0.5 rounded-[9px] bg-[#767680]/12 dark:bg-[#2C2C2E] p-0.5"
          >
            {GRADIENT_ANGLES.map((deg) => {
              const active = config.angle === deg && config.preset !== 'solid';
              return (
                <button
                  key={deg}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleAngleChange(deg)}
                  className={`h-8 min-w-[44px] rounded-[7px] px-2 text-[11.5px] font-mono tabular-nums font-medium transition-all cursor-pointer ${
                    active
                      ? 'bg-white dark:bg-[#636366] text-black dark:text-white shadow-xs'
                      : 'text-[#6D6D72] dark:text-[#AEAEB2] hover:text-black dark:hover:text-white'
                  }`}
                >
                  {deg}°
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );

  if (variant === 'inline') {
    return (
      <div className="px-4 py-3.5 space-y-3">
        <div className="flex items-center gap-2">
          <Palette className="h-4 w-4 ios-accent-text shrink-0" aria-hidden="true" />
          <div className="text-[15px] text-black dark:text-white">
            {isEn ? 'Sent Bubble Gradient Theme' : 'Warna Gradien Gelembung Pesan'}
          </div>
        </div>
        {content}
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-3 sm:p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isEn ? 'Customize chat bubble colors' : 'Kustomisasi warna gelembung pesan'}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden rounded-[22px] border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#1C1C1E] shadow-2xl animate-modal-in"
      >
        <div className="flex items-center justify-between gap-3 border-b border-black/[0.08] dark:border-white/[0.1] px-5 py-3.5 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[11px] ios-accent-soft ios-accent-text">
              <Palette className="h-4.5 w-4.5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="text-[15.5px] font-bold text-black dark:text-white truncate">
                {isEn ? 'Bubble Colors & Gradients' : 'Warna & Gradien Gelembung'}
              </h2>
              <p className="text-[11.5px] text-[#8E8E93] truncate">
                {isEn ? 'Saved automatically to this device' : 'Tersimpan otomatis di perangkat ini'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isEn ? 'Close bubble customizer' : 'Tutup kustomisasi warna'}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-black/[0.06] dark:bg-white/[0.1] text-[#3C3C43] dark:text-[#EBEBF5] hover:bg-black/[0.1] cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto chat-scrollbar p-5">
          {content}
        </div>
      </div>
    </div>
  );
}
