import type {
  JsonObject,
  Synth80PresetEntry,
  Synth80PresetMeta,
  Synth80State,
} from '../../protocol/types';

// Synth80State from the instance snapshot, read defensively (the state arrives in parts: each
// top-level key is replaced on its own, and an older plugin may lack one).

export interface Synth80View {
  presetMeta: Synth80PresetMeta | undefined;
  patches: readonly Synth80PresetEntry[];
  accessError: boolean;
  current: { path: string | null; name: string };
  favorites: readonly string[];
  recent: readonly string[];
  restore: { name: string } | null;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const stringList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

function isEntry(v: unknown): v is Synth80PresetEntry {
  return isObject(v) && typeof v.name === 'string' && typeof v.path === 'string' && v.path !== '';
}

export function readSynth80State(state: JsonObject | undefined): Synth80View {
  const s = (state ?? {}) as Partial<Synth80State> & Record<string, unknown>;
  const library = (isObject(s.library) ? s.library : {}) as Record<string, unknown>;
  const current = (isObject(s.current) ? s.current : {}) as Record<string, unknown>;
  const restore =
    isObject(s.restore) && typeof s.restore.name === 'string' ? { name: s.restore.name } : null;
  return {
    presetMeta: isObject(s.presetMeta) ? (s.presetMeta as Synth80PresetMeta) : undefined,
    patches: Array.isArray(library.patches) ? library.patches.filter(isEntry) : [],
    accessError: library.accessError === true,
    current: {
      path: typeof current.path === 'string' ? current.path : null,
      name: typeof current.name === 'string' ? current.name : '',
    },
    favorites: stringList(s.favorites),
    recent: stringList(s.recent),
    restore,
  };
}
