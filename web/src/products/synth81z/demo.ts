import type { DemoInstance } from '../../core';
import type {
  InstanceSnapshot,
  JsonObject,
  PublicInstanceInfo,
  Synth81ZPresetEntry,
  Synth81ZPresetMeta,
  Synth81ZState,
} from '../../protocol/types';
import { DEMO_FX_TYPES, formatSynth81zText, synth81zDemoParams } from './editorDemo';
import { applyDemoMixerCommand, createDemoMixer } from './mixer/demoMixer';
import { kindOfMode, type PresetKind } from './state';

// Demo Mode instance for Synth81Z: the editor's parameters (editorDemo.ts) and the preset browser
// with both lists (Voices in SINGLE, Performances in PERFORMANCE). The libraries are invented
// (they are not Synth81Z's factory sets); the commands change the state as the plugin would.

export const DEMO_INSTANCE_ID = 'demo-synth81z-1';
export const DEMO_SHORT_ID = 10;

export const DEMO_INFO: PublicInstanceInfo = {
  instanceId: DEMO_INSTANCE_ID,
  instanceShortId: DEMO_SHORT_ID,
  pluginType: 'synth81z',
  pluginName: 'Synth81Z',
  trackName: 'FM Keys',
  trackColor: '#3a7bd5',
  presetName: 'Tine Piano',
  nickname: '',
  format: 'Demo',
  schemaHash: 'demo-synth81z-v1',
};

/** As Synth81Z's presetTags.ts (the plugin sends it in presetMeta). */
export const DEMO_META: Synth81ZPresetMeta = {
  tags: [
    'Bass',
    'Bowed String',
    'Brass & Poly',
    'Keyboard',
    'Lead',
    'Mallet & Bell',
    'Pad & Strings',
    'Plucked String',
    'SE & Percussions',
    'Seq & Arp',
    'Woodwinds',
  ],
  folderAliases: {
    bass: 'Bass',
    'bowed string': 'Bowed String',
    'brass & poly': 'Brass & Poly',
    keyboard: 'Keyboard',
    lead: 'Lead',
    'mallet & bell': 'Mallet & Bell',
    'pad & strings': 'Pad & Strings',
    'plucked string': 'Plucked String',
    'se & percussions': 'SE & Percussions',
    'seq & arp': 'Seq & Arp',
    woodwinds: 'Woodwinds',
  },
  prefixAliases: { BS: 'Bass', EP: 'Keyboard', LD: 'Lead', PD: 'Pad & Strings', ARP: 'Seq & Arp' },
  prefixPattern: '^([A-Za-z]{2,3})([ _])',
  artistFolderPrefix: '- ',
  recentLimit: 30,
};

const VOICE_FOLDERS: Record<string, string[]> = {
  Bass: ['Solid Bass', 'Wood Pluck Bass', 'Synth Bass 1', 'Fretless FM'],
  'Bowed String': ['Cello Section', 'Slow Violin'],
  'Brass & Poly': ['Bright Brass', 'Poly Stab', 'Horn Swell'],
  Keyboard: ['Tine Piano', 'Rock Organ', 'Clavi', 'Glass EP'],
  Lead: ['Square Lead', 'Sync Whistle', 'Solo Brass'],
  'Mallet & Bell': ['Tubular Bell', 'Marimba', 'Vibes'],
  'Pad & Strings': ['Warm Pad', 'Choir Pad', 'Sweep Strings'],
  'Plucked String': ['Nylon Guitar', 'Koto', 'Harp'],
  'SE & Percussions': ['Laser', 'Wind Noise', 'Log Drum'],
  Woodwinds: ['Flute', 'Clarinet', 'Oboe'],
};

const PERFORMANCE_FOLDERS: Record<string, string[]> = {
  'Brass & Poly': ['Brass Section', 'Poly Layers'],
  Keyboard: ['EP Stack', 'Split Bass Piano'],
  'Pad & Strings': ['Orchestra Pad', 'Dream Layers'],
};

function buildVoices(): Synth81ZPresetEntry[] {
  const out: Synth81ZPresetEntry[] = [];
  for (const [folder, names] of Object.entries(VOICE_FOLDERS)) {
    for (const name of names) out.push({ name, path: `${folder}/${name}.81v`, isFactory: true });
  }
  for (const name of ['BS_Growl', 'EP_Soft', 'LD_Wild', 'ARP_Ticker']) {
    out.push({ name, path: `- Demo Artist/${name}.81v`, isFactory: true });
  }
  out.push({ name: 'My Bell', path: 'My Bell.81v', tags: ['Mallet & Bell'] });
  out.push({ name: 'Live Brass', path: 'Live Set/Live Brass.81v' });
  out.push({ name: 'Init', path: 'builtin:init', isBuiltin: true });
  return out;
}

function buildPerformances(): Synth81ZPresetEntry[] {
  const out: Synth81ZPresetEntry[] = [
    { name: 'Init SINGLE', path: '- Initialize/Init SINGLE.81p', isBuiltin: true },
  ];
  for (const [folder, names] of Object.entries(PERFORMANCE_FOLDERS)) {
    for (const name of names) out.push({ name, path: `${folder}/${name}.81p`, isFactory: true });
  }
  out.push({ name: 'Split Lead', path: '- Demo Artist/Split Lead.81p', isFactory: true });
  out.push({ name: 'Song A', path: 'Live Set/Song A.81p' });
  return out;
}

export function createDemoSnapshot(): InstanceSnapshot {
  const state: Synth81ZState = {
    presetMeta: DEMO_META,
    mode: 'single',
    voices: { presets: buildVoices() },
    performances: { presets: buildPerformances() },
    current: {
      voice: { path: 'Keyboard/Tine Piano.81v', name: 'Tine Piano' },
      performance: { path: '- Initialize/Init SINGLE.81p', name: 'Init SINGLE' },
    },
    favorites: { voice: ['Keyboard/Glass EP.81v', 'My Bell.81v'], performance: [] },
    recent: { voice: ['Keyboard/Tine Piano.81v', 'Bass/Solid Bass.81v'], performance: [] },
    restore: null,
    fxMeta: { types: DEMO_FX_TYPES },
    mixer: null,
  };
  return {
    instanceId: DEMO_INSTANCE_ID,
    instanceShortId: DEMO_SHORT_ID,
    schemaHash: 'demo-synth81z-v1',
    compact: false,
    meterLayout: { levelFields: ['outPeakL', 'outPeakR'], spectrumBins: 0 },
    params: synth81zDemoParams(),
    state: state as unknown as InstanceSnapshot['state'],
  };
}

const LIBRARY_KEY = { voice: 'voices', performance: 'performances' } as const;

/** The demo plugin's restore point (the plugin keeps the whole sound; the demo only its ref). */
let demoRestore: { kind: PresetKind; path: string | null; name: string } | null = null;

export function demoInvokeCommand(
  request: { command: string; args: unknown },
  raw: JsonObject,
): JsonObject | null {
  const state = raw as unknown as Synth81ZState;
  const args = (request.args ?? {}) as Record<string, unknown>;
  const kind: PresetKind = args.kind === 'performance' ? 'performance' : 'voice';
  const path = typeof args.path === 'string' ? args.path : '';
  const library = state[LIBRARY_KEY[kind]]?.presets ?? [];
  const byKind = <T>(value: { voice: T; performance: T }, next: T) => ({ ...value, [kind]: next });
  const patch = (p: Partial<Synth81ZState>) => p as unknown as JsonObject;
  switch (request.command) {
    case 'synth81z.selectMode':
      // PERFORMANCE brings back the Performance the plugin keeps (its mixer); SINGLE has none.
      if (args.mode === 'single') return patch({ mode: 'single', mixer: null });
      return args.mode === 'performance'
        ? patch({ mode: 'performance', mixer: state.mixer ?? createDemoMixer() })
        : null;
    case 'synth81z.loadPreset': {
      const entry = library.find((e) => e.path === path);
      if (!entry) return null;
      // A Voice loads into SINGLE; a Performance makes the plugin PERFORMANCE.
      return patch({
        mode: kind === 'performance' ? 'performance' : 'single',
        current: byKind(state.current, { path, name: entry.name }),
        mixer: kind === 'performance' ? createDemoMixer() : null,
      });
    }
    case 'synth81z.setFavorite': {
      const favs = (state.favorites?.[kind] ?? []).filter((p) => p !== path);
      return patch({
        favorites: byKind(state.favorites, args.favorite === true ? [...favs, path] : favs),
      });
    }
    case 'synth81z.addRecent': {
      const limit = state.presetMeta?.recentLimit ?? 30;
      const next = [path, ...(state.recent?.[kind] ?? []).filter((p) => p !== path)];
      return patch({ recent: byKind(state.recent, next.slice(0, limit)) });
    }
    case 'synth81z.captureRestore': {
      const mode = kindOfMode(state.mode);
      demoRestore = { kind: mode, ...state.current[mode] };
      return patch({ restore: { kind: mode, name: state.current[mode].name } });
    }
    case 'synth81z.restore':
      if (!demoRestore || demoRestore.kind !== kindOfMode(state.mode)) return null;
      return patch({
        current: {
          ...state.current,
          [demoRestore.kind]: { path: demoRestore.path, name: demoRestore.name },
        },
      });
    case 'synth81z.discardRestore':
      demoRestore = null;
      return patch({ restore: null });
    case 'synth81z.setTags': {
      const entry = library.find((e) => e.path === path);
      if (!entry || entry.isBuiltin || entry.isReadOnly) return null;
      const tags = Array.isArray(args.tags) ? (args.tags as string[]) : null;
      const next = library.map((e) => {
        if (e.path !== path) return e;
        const { tags: _old, ...rest } = e;
        return tags ? { ...rest, tags } : rest;
      });
      return patch({ [LIBRARY_KEY[kind]]: { ...state[LIBRARY_KEY[kind]], presets: next } });
    }
    case 'synth81z.editPartVoiceInSingle': {
      // SINGLE with the part's voice (the Performance is kept by the plugin, so no mixer here).
      const p = typeof args.part === 'number' ? state.mixer?.parts[args.part] : undefined;
      if (!p) return null;
      return patch({
        mode: 'single',
        mixer: null,
        current: { ...state.current, voice: { path: p.path ?? null, name: p.name } },
      });
    }
    default: {
      // The mixer's commands (setNavScope changes ◀▶ only).
      const mixer = applyDemoMixerCommand(
        state.mixer ?? null,
        request,
        state.voices?.presets ?? [],
        state.current?.voice,
      );
      return mixer ? patch({ mixer }) : null;
    }
  }
}

export const synth81zDemo: DemoInstance = {
  info: DEMO_INFO,
  createSnapshot: createDemoSnapshot,
  formatDisplayText: formatSynth81zText,
  tick: ({ tSec }) => {
    const body = -18 + 3 * Math.sin(tSec * 1.1) + (Math.random() - 0.5) * 2;
    return { levels: [body, body - 0.6] };
  },
  invokeCommand: (request, state) => demoInvokeCommand(request, state),
};
