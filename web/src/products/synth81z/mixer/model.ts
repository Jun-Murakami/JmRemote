// PERFORMANCE mode's mixer: Synth81zState.mixer read defensively, and the plugin's ways of showing
// its PCED raw values (Synth81Z webui performanceMixerFormat.ts). The values stay raw everywhere
// (as the plugin sends and takes them); only the labels convert.
import type {
  Synth81ZMixer,
  Synth81ZMixerCommon,
  Synth81ZMixerPart,
} from '../../../protocol/types';

export const PART_COUNT = 8;
export const EFFECT_DATA_BYTES = 55;

export type PartField =
  | 'maxNotes'
  | 'receiveChannel'
  | 'lowNote'
  | 'highNote'
  | 'detune'
  | 'noteShift'
  | 'volume'
  | 'pan'
  | 'mute'
  | 'lfoSelect'
  | 'lfoOwn'
  | 'microTune';

export type CommonField =
  'microTuneTable' | 'microTuneKey' | 'assignMode' | 'effectSelect' | 'multiTimbral' | 'effectData';

// ---- reading the state ---------------------------------------------------------------------------

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const int = (v: unknown, fallback: number, lo: number, hi: number): number =>
  typeof v === 'number' && Number.isFinite(v)
    ? Math.min(hi, Math.max(lo, Math.round(v)))
    : fallback;

function readPart(v: unknown): Synth81ZMixerPart {
  const p = isObject(v) ? v : {};
  return {
    name: typeof p.name === 'string' ? p.name : '',
    edited: p.edited === true,
    path: typeof p.path === 'string' && p.path !== '' ? p.path : null,
    maxNotes: int(p.maxNotes, 0, 0, 32),
    receiveChannel: int(p.receiveChannel, 16, 0, 16),
    lowNote: int(p.lowNote, 0, 0, 127),
    highNote: int(p.highNote, 127, 0, 127),
    detune: int(p.detune, DETUNE_CENTER, 0, 14),
    noteShift: int(p.noteShift, NOTE_SHIFT_CENTER, 0, 48),
    pan: int(p.pan, 0, -100, 100),
    volume: int(p.volume, 99, 0, 99),
    mute: p.mute === true,
    lfoSelect: int(p.lfoSelect, 0, 0, 3),
    lfoOwn: p.lfoOwn === true,
    microTune: p.microTune === true,
  };
}

function readCommon(v: unknown): Synth81ZMixerCommon {
  const c = isObject(v) ? v : {};
  const data = Array.isArray(c.effectData) ? c.effectData : [];
  return {
    microTuneTable: int(c.microTuneTable, 2, 0, 12),
    microTuneKey: int(c.microTuneKey, 0, 0, 11),
    assignMode: int(c.assignMode, 0, 0, 1),
    effectSelect: int(c.effectSelect, 0, 0, 3),
    effectData: Array.from({ length: EFFECT_DATA_BYTES }, (_, i) => int(data[i], 0, 0, 127)),
  };
}

/** The live Performance's mixer, or null (SINGLE, or an older plugin without one). */
export function readMixer(v: unknown): Synth81ZMixer | null {
  if (!isObject(v) || !Array.isArray(v.parts)) return null;
  return {
    generation: typeof v.generation === 'string' ? v.generation : '',
    polyphony: int(v.polyphony, 16, 1, 32),
    overCapacity: v.overCapacity === true,
    multiTimbral: v.multiTimbral === true,
    solo: int(v.solo, -1, -1, PART_COUNT - 1),
    parts: Array.from({ length: PART_COUNT }, (_, i) => readPart((v.parts as unknown[])[i])),
    common: readCommon(v.common),
  };
}

/**
 * The most Max Notes `part` may take: what the polyphony leaves after the other parts. Over
 * capacity (the polyphony was lowered under the total) a part may only go down, as in the plugin.
 */
export function maxNotesLimit(mixer: Synth81ZMixer, part: number): number {
  const current = mixer.parts[part]?.maxNotes ?? 0;
  const others = mixer.parts.reduce((n, p, i) => (i === part ? n : n + p.maxNotes), 0);
  const left = Math.max(0, Math.min(32, mixer.polyphony - others));
  // Over capacity, `left` is below what the part has: it keeps that much, and may only lower it.
  return Math.max(left, current);
}

// ---- labels (as the plugin's mixer) --------------------------------------------------------------

export const NOTE_NAMES = [
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
] as const;

/** MIDI note → the hardware's name (C-2 = 0 … G8 = 127). */
export function noteName(note: number): string {
  const n = Math.max(0, Math.min(127, Math.round(note)));
  return `${NOTE_NAMES[n % 12]}${Math.floor(n / 12) - 2}`;
}

/** 0..15 → "1".."16", 16 → "OMNI". */
export const receiveChannelLabel = (channel: number): string =>
  channel >= 16 ? 'OMNI' : String(Math.max(0, channel) + 1);

export const signedLabel = (value: number): string => (value > 0 ? `+${value}` : String(value));

export const DETUNE_CENTER = 7;
export const NOTE_SHIFT_CENTER = 24;
export const DELAY_PITCH_CENTER = 24;

/** -100 = I (L), 0 = I+II, +100 = II (R): "L50" / "C" / "R50". */
export function panLabel(pan: number): string {
  const p = Math.max(-100, Math.min(100, Math.round(pan)));
  if (p === 0) return 'C';
  return p < 0 ? `L${-p}` : `R${p}`;
}

/** The mixer's LFO choices: Own (the plugin's layer extension), then the hardware's. */
export const LFO_OWN = 4;
export const LFO_OPTIONS: readonly { value: number; label: string }[] = [
  { value: LFO_OWN, label: 'Own' },
  { value: 0, label: 'Off' },
  { value: 1, label: 'LFO 1' },
  { value: 2, label: 'LFO 2' },
  { value: 3, label: 'Vib' },
];
export const lfoValue = (part: Synth81ZMixerPart): number =>
  part.lfoOwn ? LFO_OWN : part.lfoSelect;
export const lfoLabel = (part: Synth81ZMixerPart): string =>
  LFO_OPTIONS.find((o) => o.value === lfoValue(part))?.label ?? 'Off';

/** The hardware's MICRO TUNING SELECT table: the user tables, then presets 1..11. */
export const MICRO_TUNE_TABLE_LABELS = [
  'Oct (user)',
  'Full (user)',
  '1 Equal',
  '2 Pure (major)',
  '3 Pure (minor)',
  '4 Mean tone',
  '5 Pythagorean',
  '6 Werckmeister',
  '7 Kirnberger',
  '8 Vallotti & Young',
  '9 1/4 Shift equal',
  '10 1/4 tone',
  '11 1/8 tone',
] as const;
/** The key matters only for presets 2..5 (tables 3..6). */
export const microTuneTableUsesKey = (table: number): boolean => table >= 3 && table <= 6;

export const ASSIGN_MODE_LABELS = ['Normal', 'Alternate'] as const;
export const MIDI_ROUTING_LABELS = ['All', 'Multi'] as const;
export const EFFECT_SELECT_LABELS = ['Off', 'Delay', 'Pan', 'Chord'] as const;
export const PAN_DIRECTION_LABELS = ['I → II', 'II → I'] as const;
export const PAN_SELECT_LABELS = ['LFO', 'Velocity', 'Note', '3 (?)'] as const;

/** Delay time 0..127 → 0.01 s .. 1.28 s ((time + 1) × 10 ms). */
export function delayTimeLabel(raw: number): string {
  const t = Math.max(0, Math.min(127, Math.round(raw)));
  return `${((t + 1) / 100).toFixed(2)} s`;
}

/** The effect data bytes the Option page edits. */
export const EFFECT_BYTE = {
  delayTime: 0,
  delayPitch: 1,
  delayFeedback: 2,
  delayLevel: 3,
  panSelect: 4,
  panDirection: 5,
  panRange: 6,
} as const;
