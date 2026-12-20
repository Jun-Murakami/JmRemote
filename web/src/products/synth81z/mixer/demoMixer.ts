// Demo Mode's Performance mixer: a made-up 4-part split / layer, and the mixer commands applied as
// the plugin would (raw values, pan sent as 0..200, the Max Notes total kept within polyphony).
import type {
  Synth81ZMixer,
  Synth81ZMixerPart,
  Synth81ZPresetEntry,
} from '../../../protocol/types';
import {
  DETUNE_CENTER,
  EFFECT_DATA_BYTES,
  maxNotesLimit,
  NOTE_SHIFT_CENTER,
  PART_COUNT,
} from './model';

const part = (p: Partial<Synth81ZMixerPart>): Synth81ZMixerPart => ({
  name: 'Init',
  edited: false,
  maxNotes: 0,
  receiveChannel: 16,
  lowNote: 0,
  highNote: 127,
  detune: DETUNE_CENTER,
  noteShift: NOTE_SHIFT_CENTER,
  pan: 0,
  volume: 99,
  mute: false,
  lfoSelect: 0,
  lfoOwn: true,
  microTune: false,
  ...p,
});

export function createDemoMixer(): Synth81ZMixer {
  const parts = [
    part({ name: 'Tine Piano', maxNotes: 6, receiveChannel: 0, lowNote: 48, volume: 92 }),
    part({ name: 'Solid Bass', maxNotes: 2, receiveChannel: 0, highNote: 47, noteShift: 12 }),
    part({ name: 'Warm Pad', maxNotes: 4, receiveChannel: 0, lowNote: 48, pan: -30, volume: 70 }),
    part({ name: 'Glass EP', maxNotes: 2, receiveChannel: 1, pan: 40, detune: 9, edited: true }),
  ];
  while (parts.length < PART_COUNT) parts.push(part({}));
  const effectData = Array.from({ length: EFFECT_DATA_BYTES }, () => 49);
  effectData.splice(0, 7, 40, 24, 3, 60, 0, 0, 50);
  return {
    generation: '1',
    polyphony: 16,
    overCapacity: false,
    multiTimbral: true,
    solo: -1,
    parts,
    common: { microTuneTable: 2, microTuneKey: 0, assignMode: 0, effectSelect: 0, effectData },
  };
}

const clampInt = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(v)));

/** The voices of `name`'s folder in the library, in order (the mixer's ◀ ▶). */
function folderOf(voices: readonly Synth81ZPresetEntry[], name: string): Synth81ZPresetEntry[] {
  const entry = voices.find((v) => v.name === name && !v.isBuiltin);
  if (!entry) return [];
  const folder = entry.path.includes('/') ? entry.path.slice(0, entry.path.lastIndexOf('/')) : '';
  return voices.filter((v) => {
    if (v.isBuiltin) return false;
    const f = v.path.includes('/') ? v.path.slice(0, v.path.lastIndexOf('/')) : '';
    return f === folder;
  });
}

/**
 * Applies a mixer command to the demo's mixer: the next mixer, or null when the command is not a
 * mixer command or is refused (another generation, a value out of range).
 */
export function applyDemoMixerCommand(
  mixer: Synth81ZMixer | null,
  request: { command: string; args: unknown },
  voices: readonly Synth81ZPresetEntry[],
): Synth81ZMixer | null {
  if (!mixer) return null;
  const a = (request.args ?? {}) as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === 'number' ? v : Number.NaN);
  const p = n(a.part);
  const stale = a.generation !== undefined && a.generation !== mixer.generation;
  switch (request.command) {
    case 'synth81z.setSolo':
      return Number.isInteger(p) && p >= -1 && p < PART_COUNT ? { ...mixer, solo: p } : null;
    case 'synth81z.editPart': {
      if (stale || !Number.isInteger(p) || p < 0 || p >= PART_COUNT) return null;
      const v = n(a.value);
      const cur = mixer.parts[p];
      const next: Synth81ZMixerPart = { ...cur };
      switch (a.field) {
        case 'maxNotes':
          next.maxNotes = clampInt(v, 0, maxNotesLimit(mixer, p));
          break;
        case 'receiveChannel':
          next.receiveChannel = clampInt(v, 0, 16);
          break;
        case 'lowNote':
          next.lowNote = clampInt(v, 0, 127);
          break;
        case 'highNote':
          next.highNote = clampInt(v, 0, 127);
          break;
        case 'detune':
          next.detune = clampInt(v, 0, 14);
          break;
        case 'noteShift':
          next.noteShift = clampInt(v, 0, 48);
          break;
        case 'volume':
          next.volume = clampInt(v, 0, 99);
          break;
        case 'pan':
          next.pan = clampInt(v, 0, 200) - 100;
          break;
        case 'mute':
          next.mute = v >= 1;
          break;
        case 'lfoSelect':
          next.lfoSelect = clampInt(v, 0, 3);
          break;
        case 'lfoOwn':
          next.lfoOwn = v >= 1;
          break;
        case 'microTune':
          next.microTune = v >= 1;
          break;
        default:
          return null;
      }
      const parts = mixer.parts.map((x, i) => (i === p ? next : x));
      const total = parts.reduce((s, x) => s + x.maxNotes, 0);
      return { ...mixer, parts, overCapacity: total > mixer.polyphony };
    }
    case 'synth81z.editCommon': {
      if (stale) return null;
      const v = clampInt(n(a.value), 0, 127);
      const c = mixer.common;
      switch (a.field) {
        case 'microTuneTable':
          return { ...mixer, common: { ...c, microTuneTable: Math.min(12, v) } };
        case 'microTuneKey':
          return { ...mixer, common: { ...c, microTuneKey: Math.min(11, v) } };
        case 'assignMode':
          return { ...mixer, common: { ...c, assignMode: Math.min(1, v) } };
        case 'effectSelect':
          return { ...mixer, common: { ...c, effectSelect: Math.min(3, v) } };
        case 'multiTimbral':
          return { ...mixer, multiTimbral: v >= 1 };
        case 'effectData': {
          const i = n(a.index);
          if (!Number.isInteger(i) || i < 0 || i >= EFFECT_DATA_BYTES) return null;
          const effectData = c.effectData.map((x, j) => (j === i ? v : x));
          return { ...mixer, common: { ...c, effectData } };
        }
        default:
          return null;
      }
    }
    case 'synth81z.stepPartVoice': {
      if (stale || !Number.isInteger(p) || p < 0 || p >= PART_COUNT) return null;
      const folder = folderOf(voices, mixer.parts[p].name);
      const at = folder.findIndex((v) => v.name === mixer.parts[p].name);
      const to = folder[at + (a.direction === -1 ? -1 : 1)];
      if (!to) return null;
      const parts = mixer.parts.map((x, i) =>
        i === p ? { ...x, name: to.name, edited: false } : x,
      );
      return { ...mixer, parts };
    }
    default:
      return null;
  }
}
