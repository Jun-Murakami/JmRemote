import type {
  JsonObject,
  Synth80FxMeta,
  Synth81ZPresetEntry,
  Synth81ZPresetMeta,
  Synth81ZState,
} from '../../protocol/types';

// Synth81ZState from the instance snapshot, read defensively (the state arrives in parts: each
// top-level key is replaced on its own, and an older plugin may lack one).

export type PresetKind = 'voice' | 'performance';
export type SynthMode = 'single' | 'performance';

/** The list a mode shows (the plugin's PresetBar: Single = Voice, Performance = Performance). */
export const kindOfMode = (mode: SynthMode): PresetKind =>
  mode === 'performance' ? 'performance' : 'voice';

export interface Synth81zList {
  presets: readonly Synth81ZPresetEntry[];
  accessError: boolean;
  current: { path: string | null; name: string };
  favorites: readonly string[];
  recent: readonly string[];
}

export interface Synth81zView {
  presetMeta: Synth81ZPresetMeta | undefined;
  mode: SynthMode;
  voice: Synth81zList;
  performance: Synth81zList;
  restore: { kind: PresetKind; name: string } | null;
  fxMeta: Synth80FxMeta | undefined;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const stringList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

function isEntry(v: unknown): v is Synth81ZPresetEntry {
  return isObject(v) && typeof v.name === 'string' && typeof v.path === 'string' && v.path !== '';
}

function readCurrent(v: unknown): { path: string | null; name: string } {
  const c = isObject(v) ? v : {};
  return {
    path: typeof c.path === 'string' ? c.path : null,
    name: typeof c.name === 'string' ? c.name : '',
  };
}

export function readSynth81zState(state: JsonObject | undefined): Synth81zView {
  const s = (state ?? {}) as Partial<Synth81ZState> & Record<string, unknown>;
  const objectOf = (v: unknown): Record<string, unknown> => (isObject(v) ? v : {});
  const current = objectOf(s.current);
  const favorites = objectOf(s.favorites);
  const recent = objectOf(s.recent);
  const list = (library: unknown, kind: PresetKind): Synth81zList => {
    const l = objectOf(library);
    return {
      presets: Array.isArray(l.presets) ? l.presets.filter(isEntry) : [],
      accessError: l.accessError === true,
      current: readCurrent(current[kind]),
      favorites: stringList(favorites[kind]),
      recent: stringList(recent[kind]),
    };
  };
  const restore =
    isObject(s.restore) &&
    typeof s.restore.name === 'string' &&
    (s.restore.kind === 'voice' || s.restore.kind === 'performance')
      ? { kind: s.restore.kind, name: s.restore.name }
      : null;
  return {
    presetMeta: isObject(s.presetMeta) ? (s.presetMeta as Synth81ZPresetMeta) : undefined,
    mode: s.mode === 'performance' ? 'performance' : 'single',
    voice: list(s.voices, 'voice'),
    performance: list(s.performances, 'performance'),
    restore,
    fxMeta: isObject(s.fxMeta) ? (s.fxMeta as Synth80FxMeta) : undefined,
  };
}
