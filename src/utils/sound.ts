export type SoundTone =
  | 'tritone'
  | 'note'
  | 'aurora'
  | 'bamboo'
  | 'chord'
  | 'droplet'
  | 'pulse'
  | 'chime'
  | 'bell'
  | 'soft';

export type SoundCategory = 'Klasik' | 'Modern' | 'Alami' | 'Minimal';

export interface SoundToneOption {
  key: SoundTone;
  label: string;
  desc: string;
  category: SoundCategory;
  durationLabel: string;
}

export type KeyboardSwitchType = 'blue' | 'brown' | 'red' | 'thock';

export type KeyKind = 'alpha' | 'space' | 'enter' | 'backspace' | 'ignore';

export interface KeyboardSwitchOption {
  key: KeyboardSwitchType;
  label: string;
  tag: string;
  desc: string;
}

export interface SoundPreferences {
  enabled: boolean;
  playSentPop: boolean;
  browserNotifications: boolean;
  tone: SoundTone;
  volume: number; // 0 to 1
  mechKeyboardEnabled: boolean;
  mechKeyboardSwitch: KeyboardSwitchType;
  mechKeyboardVolume: number; // 0 to 1
}

export const KEYBOARD_SWITCH_OPTIONS: KeyboardSwitchOption[] = [
  {
    key: 'blue',
    label: 'Blue',
    tag: 'Clicky',
    desc: 'Suara klik tajam & renyah khas switch Cherry MX Blue',
  },
  {
    key: 'brown',
    label: 'Brown',
    tag: 'Tactile',
    desc: 'Ketukan taktil seimbang, hangat, dan tidak terlalu bising',
  },
  {
    key: 'red',
    label: 'Red',
    tag: 'Linear',
    desc: 'Halus, ringan, dan lembut untuk mengetik cepat',
  },
  {
    key: 'thock',
    label: 'Thock',
    tag: 'Creamy',
    desc: 'Bass dalam & empuk ala keyboard kustom berpelumas',
  },
];

const VALID_SWITCH_SET = new Set<string>(KEYBOARD_SWITCH_OPTIONS.map((s) => s.key));

export function isValidKeyboardSwitch(value: unknown): value is KeyboardSwitchType {
  return typeof value === 'string' && VALID_SWITCH_SET.has(value);
}

export function getKeyboardSwitchOption(key: KeyboardSwitchType): KeyboardSwitchOption {
  return KEYBOARD_SWITCH_OPTIONS.find((s) => s.key === key) ?? KEYBOARD_SWITCH_OPTIONS[0];
}

const IGNORED_KEYS = new Set([
  'Shift',
  'Control',
  'Alt',
  'Meta',
  'CapsLock',
  'NumLock',
  'ScrollLock',
  'Escape',
  'Tab',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'Insert',
  'ContextMenu',
  'Dead',
  'Process',
]);

/**
 * Classifies a KeyboardEvent.key into a mechanical acoustic profile.
 * Returns 'ignore' for modifiers, navigation, and function keys.
 */
export function classifyKeyKind(key: string): KeyKind {
  if (!key || IGNORED_KEYS.has(key) || /^F\d{1,2}$/.test(key)) return 'ignore';
  if (key === ' ') return 'space';
  if (key === 'Enter') return 'enter';
  if (key === 'Backspace' || key === 'Delete') return 'backspace';
  if (key.length === 1) return 'alpha';
  return 'ignore';
}

export const SOUND_CATEGORIES: Array<'Semua' | SoundCategory> = [
  'Semua',
  'Klasik',
  'Modern',
  'Alami',
  'Minimal',
];

export const SOUND_TONE_OPTIONS: SoundToneOption[] = [
  {
    key: 'tritone',
    label: 'Tri-Tone (iOS)',
    desc: 'Nada tiga ketuk klasik ikonik khas iPhone',
    category: 'Klasik',
    durationLabel: '0.6d',
  },
  {
    key: 'note',
    label: 'Note',
    desc: 'Dentingan kristal singkat, jernih, dan modern',
    category: 'Modern',
    durationLabel: '0.3d',
  },
  {
    key: 'aurora',
    label: 'Aurora',
    desc: 'Harmoni berkilau naik ala nada iOS terbaru',
    category: 'Modern',
    durationLabel: '0.7d',
  },
  {
    key: 'bamboo',
    label: 'Bamboo',
    desc: 'Ketukan kayu lembut yang hangat dan organik',
    category: 'Alami',
    durationLabel: '0.4d',
  },
  {
    key: 'chord',
    label: 'Chord',
    desc: 'Akor piano elektrik lembut berlapis tiga nada',
    category: 'Klasik',
    durationLabel: '0.6d',
  },
  {
    key: 'droplet',
    label: 'Tetesan Air',
    desc: 'Efek gelembung air jernih dengan pantulan halus',
    category: 'Alami',
    durationLabel: '0.3d',
  },
  {
    key: 'pulse',
    label: 'Pulse',
    desc: 'Gema ganda ritmis yang tegas namun elegan',
    category: 'Modern',
    durationLabel: '0.5d',
  },
  {
    key: 'chime',
    label: 'Chime Lembut',
    desc: 'Dua nada halus untuk fokus kerja harian',
    category: 'Alami',
    durationLabel: '0.4d',
  },
  {
    key: 'bell',
    label: 'Lonceng Kaca',
    desc: 'Bunyi lonceng kristal sedikit lebih panjang',
    category: 'Klasik',
    durationLabel: '0.7d',
  },
  {
    key: 'soft',
    label: 'Pop Tenang',
    desc: 'Sangat lembut dan tidak mencolok di ruangan sepi',
    category: 'Minimal',
    durationLabel: '0.2d',
  },
];

const VALID_TONE_SET = new Set<string>(SOUND_TONE_OPTIONS.map((t) => t.key));

export function isValidSoundTone(value: unknown): value is SoundTone {
  return typeof value === 'string' && VALID_TONE_SET.has(value);
}

export function getSoundToneOption(tone: SoundTone): SoundToneOption {
  return SOUND_TONE_OPTIONS.find((t) => t.key === tone) ?? SOUND_TONE_OPTIONS[0];
}

export function filterSoundTones(category: 'Semua' | SoundCategory): SoundToneOption[] {
  if (category === 'Semua') return SOUND_TONE_OPTIONS;
  return SOUND_TONE_OPTIONS.filter((t) => t.category === category);
}

export const DEFAULT_SOUND_PREFS: SoundPreferences = {
  enabled: true,
  playSentPop: true,
  browserNotifications: false,
  tone: 'tritone',
  volume: 0.65,
  mechKeyboardEnabled: false,
  mechKeyboardSwitch: 'blue',
  mechKeyboardVolume: 0.55,
};

const STORAGE_KEY = 'obrol_sound_prefs_v1';

let sharedAudioCtx: AudioContext | null = null;
let cachedNoiseBuffer: AudioBuffer | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (cachedNoiseBuffer && cachedNoiseBuffer.sampleRate === ctx.sampleRate) {
    return cachedNoiseBuffer;
  }
  const length = Math.max(1, Math.floor(ctx.sampleRate * 0.08));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) {
    data[i] = Math.random() * 2 - 1;
  }
  cachedNoiseBuffer = buffer;
  return buffer;
}

export function loadSoundPreferences(): SoundPreferences {
  if (typeof window === 'undefined') return DEFAULT_SOUND_PREFS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SOUND_PREFS;
    const parsed = JSON.parse(raw) as Partial<SoundPreferences>;
    const validTone: SoundTone = isValidSoundTone(parsed.tone)
      ? parsed.tone
      : DEFAULT_SOUND_PREFS.tone;
    const validSwitch: KeyboardSwitchType = isValidKeyboardSwitch(parsed.mechKeyboardSwitch)
      ? parsed.mechKeyboardSwitch
      : DEFAULT_SOUND_PREFS.mechKeyboardSwitch;
    return {
      enabled:
        typeof parsed.enabled === 'boolean' ? parsed.enabled : DEFAULT_SOUND_PREFS.enabled,
      playSentPop:
        typeof parsed.playSentPop === 'boolean'
          ? parsed.playSentPop
          : DEFAULT_SOUND_PREFS.playSentPop,
      browserNotifications:
        typeof parsed.browserNotifications === 'boolean'
          ? parsed.browserNotifications
          : DEFAULT_SOUND_PREFS.browserNotifications,
      tone: validTone,
      volume:
        typeof parsed.volume === 'number' && parsed.volume >= 0 && parsed.volume <= 1
          ? parsed.volume
          : DEFAULT_SOUND_PREFS.volume,
      mechKeyboardEnabled:
        typeof parsed.mechKeyboardEnabled === 'boolean'
          ? parsed.mechKeyboardEnabled
          : DEFAULT_SOUND_PREFS.mechKeyboardEnabled,
      mechKeyboardSwitch: validSwitch,
      mechKeyboardVolume:
        typeof parsed.mechKeyboardVolume === 'number' &&
        parsed.mechKeyboardVolume >= 0 &&
        parsed.mechKeyboardVolume <= 1
          ? parsed.mechKeyboardVolume
          : DEFAULT_SOUND_PREFS.mechKeyboardVolume,
    };
  } catch {
    return DEFAULT_SOUND_PREFS;
  }
}

export function saveSoundPreferences(prefs: SoundPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export function unlockAudio(): void {
  getAudioContext();
}

export function playIncomingSound(prefs: SoundPreferences, isBackground = false): void {
  if (!prefs.enabled || prefs.volume <= 0) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const gainScale = prefs.volume * (isBackground ? 0.22 : 0.16);

  const scheduleTone = (
    freq: number,
    startOffset: number,
    duration: number,
    type: OscillatorType,
    level = 1,
    endFreq?: number,
    attack = 0.012,
  ) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now + startOffset);
    if (typeof endFreq === 'number') {
      osc.frequency.exponentialRampToValueAtTime(endFreq, now + startOffset + duration * 0.85);
    }
    gain.gain.setValueAtTime(0.0001, now + startOffset);
    gain.gain.exponentialRampToValueAtTime(
      Math.max(0.0002, gainScale * level),
      now + startOffset + attack,
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + startOffset);
    osc.stop(now + startOffset + duration + 0.025);
  };

  switch (prefs.tone) {
    case 'tritone':
      scheduleTone(987.77, 0, 0.16, 'triangle', 1.0);
      scheduleTone(783.99, 0.13, 0.16, 'triangle', 0.95);
      scheduleTone(1318.51, 0.26, 0.36, 'sine', 1.0);
      scheduleTone(2637.02, 0.26, 0.22, 'sine', 0.22);
      break;
    case 'note':
      scheduleTone(1046.5, 0, 0.26, 'sine', 1.0);
      scheduleTone(1567.98, 0.025, 0.19, 'triangle', 0.65);
      scheduleTone(2093.0, 0.04, 0.14, 'sine', 0.2);
      break;
    case 'aurora':
      scheduleTone(523.25, 0, 0.36, 'sine', 0.72);
      scheduleTone(659.25, 0.06, 0.38, 'sine', 0.78);
      scheduleTone(783.99, 0.12, 0.42, 'sine', 0.85);
      scheduleTone(1046.5, 0.19, 0.48, 'triangle', 0.55);
      scheduleTone(1567.98, 0.26, 0.42, 'sine', 0.32);
      break;
    case 'bamboo':
      scheduleTone(440, 0, 0.095, 'triangle', 0.9, 310, 0.005);
      scheduleTone(880, 0, 0.055, 'sine', 0.35, 620, 0.004);
      scheduleTone(587.33, 0.11, 0.13, 'triangle', 0.95, 420, 0.005);
      scheduleTone(1174.66, 0.11, 0.08, 'sine', 0.3, 880, 0.004);
      break;
    case 'chord':
      scheduleTone(523.25, 0, 0.52, 'triangle', 0.62);
      scheduleTone(659.25, 0.02, 0.5, 'sine', 0.58);
      scheduleTone(783.99, 0.04, 0.48, 'sine', 0.55);
      scheduleTone(987.77, 0.06, 0.46, 'sine', 0.42);
      break;
    case 'droplet':
      scheduleTone(540, 0, 0.14, 'sine', 0.9, 1280, 0.006);
      scheduleTone(760, 0.13, 0.17, 'sine', 0.62, 1640, 0.006);
      break;
    case 'pulse':
      scheduleTone(880, 0, 0.13, 'sine', 0.88, undefined, 0.008);
      scheduleTone(1318.51, 0.01, 0.11, 'triangle', 0.35, undefined, 0.008);
      scheduleTone(1174.66, 0.16, 0.24, 'sine', 0.92, undefined, 0.008);
      scheduleTone(1760, 0.17, 0.18, 'triangle', 0.28, undefined, 0.008);
      break;
    case 'chime':
      scheduleTone(587.33, 0, 0.24, 'sine', 0.9);
      scheduleTone(880, 0.09, 0.32, 'sine', 0.92);
      break;
    case 'bell':
      scheduleTone(783.99, 0, 0.46, 'triangle', 0.82);
      scheduleTone(1174.66, 0.03, 0.38, 'sine', 0.68);
      scheduleTone(2349.32, 0.03, 0.26, 'sine', 0.22);
      break;
    case 'soft':
    default:
      scheduleTone(523.25, 0, 0.15, 'sine', 0.72);
      scheduleTone(659.25, 0.065, 0.17, 'sine', 0.68);
      break;
  }
}

export function playSentSound(prefs: SoundPreferences): void {
  if (!prefs.enabled || !prefs.playSentPop || prefs.volume <= 0) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(520, now);
  osc.frequency.exponentialRampToValueAtTime(880, now + 0.055);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(prefs.volume * 0.055, now + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.09);
}

export function playPreviewTone(tone: SoundTone, volume = 0.65): void {
  playIncomingSound(
    {
      ...DEFAULT_SOUND_PREFS,
      enabled: true,
      playSentPop: false,
      browserNotifications: false,
      tone,
      volume,
    },
    false,
  );
}

/**
 * Synthesizes a realistic, zero-latency mechanical keyboard switch keypress
 * using layered filtered noise transients and damped housing resonance.
 */
export function playMechKeySound(
  switchType: KeyboardSwitchType,
  keyKind: KeyKind,
  volume = 0.55,
  startOffset = 0,
): void {
  if (keyKind === 'ignore' || volume <= 0) return;
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + startOffset;
  const jitter = 0.93 + Math.random() * 0.14;
  const kindPitch =
    keyKind === 'space' ? 0.68 : keyKind === 'enter' ? 0.84 : keyKind === 'backspace' ? 0.78 : 1.0;
  const kindGain = keyKind === 'space' ? 1.18 : keyKind === 'enter' ? 1.1 : 1.0;
  const master = Math.min(1, Math.max(0.05, volume)) * 0.34 * kindGain;

  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  const noiseGain = ctx.createGain();

  const bodyOsc = ctx.createOscillator();
  const bodyGain = ctx.createGain();

  if (switchType === 'blue') {
    // Crisp metallic click jacket + snappy housing bottom-out
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(3400 * kindPitch * jitter, now);
    filter.Q.setValueAtTime(2.6, now);

    noiseGain.gain.setValueAtTime(0.0001, now);
    noiseGain.gain.linearRampToValueAtTime(master * 0.92, now + 0.002);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.022);

    bodyOsc.type = 'triangle';
    bodyOsc.frequency.setValueAtTime(520 * kindPitch * jitter, now);
    bodyOsc.frequency.exponentialRampToValueAtTime(145 * kindPitch, now + 0.026);
    bodyGain.gain.setValueAtTime(0.0001, now);
    bodyGain.gain.linearRampToValueAtTime(master * 0.42, now + 0.002);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);

    // Secondary high click snap
    const snapOsc = ctx.createOscillator();
    const snapGain = ctx.createGain();
    snapOsc.type = 'square';
    snapOsc.frequency.setValueAtTime(2800 * kindPitch * jitter, now + 0.003);
    snapOsc.frequency.exponentialRampToValueAtTime(1100 * kindPitch, now + 0.011);
    snapGain.gain.setValueAtTime(0.0001, now + 0.003);
    snapGain.gain.linearRampToValueAtTime(master * 0.14, now + 0.004);
    snapGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.013);
    snapOsc.connect(snapGain);
    snapGain.connect(ctx.destination);
    snapOsc.start(now + 0.003);
    snapOsc.stop(now + 0.018);
  } else if (switchType === 'brown') {
    // Warm balanced tactile bump
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1850 * kindPitch * jitter, now);
    filter.Q.setValueAtTime(1.8, now);

    noiseGain.gain.setValueAtTime(0.0001, now);
    noiseGain.gain.linearRampToValueAtTime(master * 0.68, now + 0.003);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.028);

    bodyOsc.type = 'sine';
    bodyOsc.frequency.setValueAtTime(340 * kindPitch * jitter, now);
    bodyOsc.frequency.exponentialRampToValueAtTime(115 * kindPitch, now + 0.034);
    bodyGain.gain.setValueAtTime(0.0001, now);
    bodyGain.gain.linearRampToValueAtTime(master * 0.56, now + 0.003);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.038);
  } else if (switchType === 'red') {
    // Smooth, muted linear keystroke
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1450 * kindPitch * jitter, now);
    filter.Q.setValueAtTime(1.1, now);

    noiseGain.gain.setValueAtTime(0.0001, now);
    noiseGain.gain.linearRampToValueAtTime(master * 0.42, now + 0.004);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.026);

    bodyOsc.type = 'sine';
    bodyOsc.frequency.setValueAtTime(240 * kindPitch * jitter, now);
    bodyOsc.frequency.exponentialRampToValueAtTime(98 * kindPitch, now + 0.032);
    bodyGain.gain.setValueAtTime(0.0001, now);
    bodyGain.gain.linearRampToValueAtTime(master * 0.5, now + 0.004);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.036);
  } else {
    // Deep, creamy lubed custom "thock"
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(920 * kindPitch * jitter, now);
    filter.Q.setValueAtTime(1.35, now);

    noiseGain.gain.setValueAtTime(0.0001, now);
    noiseGain.gain.linearRampToValueAtTime(master * 0.52, now + 0.003);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.038);

    bodyOsc.type = 'triangle';
    bodyOsc.frequency.setValueAtTime(215 * kindPitch * jitter, now);
    bodyOsc.frequency.exponentialRampToValueAtTime(76 * kindPitch, now + 0.052);
    bodyGain.gain.setValueAtTime(0.0001, now);
    bodyGain.gain.linearRampToValueAtTime(master * 0.85, now + 0.003);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.058);
  }

  noise.connect(filter);
  filter.connect(noiseGain);
  noiseGain.connect(ctx.destination);
  noise.start(now);
  noise.stop(now + 0.065);

  bodyOsc.connect(bodyGain);
  bodyGain.connect(ctx.destination);
  bodyOsc.start(now);
  bodyOsc.stop(now + 0.068);
}

/**
 * Plays a short realistic 4-keystroke burst (a, s, d, space) to preview a mechanical switch.
 */
export function playMechPreviewBurst(switchType: KeyboardSwitchType, volume = 0.55): void {
  const sequence: Array<{ kind: KeyKind; delay: number }> = [
    { kind: 'alpha', delay: 0 },
    { kind: 'alpha', delay: 0.085 },
    { kind: 'alpha', delay: 0.165 },
    { kind: 'space', delay: 0.255 },
  ];
  for (const step of sequence) {
    playMechKeySound(switchType, step.kind, volume, step.delay);
  }
}
