import type { DemoInstance } from '../../core';
import type {
  InstanceSnapshot,
  JsonObject,
  PublicInstanceInfo,
  Synth80PresetEntry,
  Synth80PresetMeta,
  Synth80State,
} from '../../protocol/types';
import { DEMO_FX_TYPES, editorDemoParams, formatEditorText } from './editorDemo';

// Demo Mode instance for Synth-80: the editor's parameters (editorDemo.ts) and the preset browser.
// The library is invented (it is not Synth-80's factory set); the commands change the state as the
// plugin would.

export const DEMO_INSTANCE_ID = 'demo-synth80-1';
export const DEMO_SHORT_ID = 9;

export const DEMO_INFO: PublicInstanceInfo = {
  instanceId: DEMO_INSTANCE_ID,
  instanceShortId: DEMO_SHORT_ID,
  pluginType: 'synth80',
  pluginName: 'Synth-80',
  trackName: 'Lead Synth',
  trackColor: '#d5503a',
  presetName: 'Sync Lead',
  nickname: '',
  format: 'Demo',
  schemaHash: 'demo-synth80-v1',
};

export const DEMO_META: Synth80PresetMeta = {
  tags: [
    'Bass',
    'Brass & Poly',
    'Keyboard',
    'Lead',
    'Mallet & Bell',
    'Pad & Strings',
    'SE & Perc',
    'Seq & Arp',
    'Woodwinds',
  ],
  folderAliases: {
    bass: 'Bass',
    lead: 'Lead',
    leads: 'Lead',
    'pad & strings': 'Pad & Strings',
    pads: 'Pad & Strings',
    'brass & poly': 'Brass & Poly',
    keyboard: 'Keyboard',
    'mallet & bell': 'Mallet & Bell',
    sequence: 'Seq & Arp',
    'se & percussions': 'SE & Perc',
    woodwinds: 'Woodwinds',
  },
  prefixAliases: {
    BS: 'Bass',
    BAS: 'Bass',
    LD: 'Lead',
    PD: 'Pad & Strings',
    KY: 'Keyboard',
    ARP: 'Seq & Arp',
    FX: 'SE & Perc',
    BL: 'Mallet & Bell',
  },
  prefixPattern: '^([A-Za-z]{2,3})([ _])',
  artistFolderPrefix: '- ',
  keyModeLabels: ['Whole', 'Split-2', 'Split-1', 'Dual'],
  assignModeLabels: ['Solo', 'Unison-1', 'Unison-2', 'Poly-1', 'Poly-2'],
  recentLimit: 30,
};

const FACTORY: Record<string, string[]> = {
  Bass: ['Deep Square', 'Rubber Bass', 'Sub Pulse', 'Wooden Bass', 'Saw Bass Dual'],
  'Brass & Poly': ['Bright Brass', 'Poly Sweep', 'Soft Horns', 'Stab 80'],
  Keyboard: ['Electric Tine', 'Hollow Organ', 'Pluck Keys', 'Clavi Funk'],
  Lead: ['Sync Lead', 'Solo Saw', 'Whistle Lead', 'Fat Unison'],
  'Mallet & Bell': ['Glass Bell', 'Marimba Tone', 'Chime Split'],
  'Pad & Strings': ['Warm Strings', 'Slow Pad', 'Choir Air', 'Wide Ensemble', 'Glass Pad'],
  'SE & Percussions': ['Laser Drop', 'Noise Wind', 'Tom Synth'],
  Sequence: ['Arp Pulse', 'Gated Steps'],
  Woodwinds: ['Breathy Flute', 'Reed Lead'],
};

function keyModeFor(name: string, i: number): number {
  if (/dual|ensemble|wide/i.test(name)) return 3;
  if (/split/i.test(name)) return 1;
  return i % 5 === 3 ? 3 : 0;
}

function buildLibrary(): Synth80PresetEntry[] {
  const out: Synth80PresetEntry[] = [];
  let i = 0;
  for (const [folder, names] of Object.entries(FACTORY)) {
    for (const name of names) {
      out.push({
        name,
        path: `${folder}/${name}.80p`,
        keyMode: keyModeFor(name, i),
        assignMode: 3,
        isFactory: true,
      });
      i++;
    }
  }
  const artist = [
    'BS_Growl01',
    'BS_Round02',
    'LD_Scream',
    'PD_Silk',
    'ARP_Ticker',
    'FX_Rise',
    'KY_Digital',
  ];
  for (const name of artist) {
    out.push({
      name,
      path: `- Demo Artist/${name}.80p`,
      keyMode: keyModeFor(name, i),
      assignMode: 4,
      isFactory: true,
    });
    i++;
  }
  out.push({
    name: 'Analog Brass',
    path: '- Second Artist/Brass & Poly/Analog Brass.80p',
    keyMode: 0,
    assignMode: 3,
    isFactory: true,
  });
  out.push({
    name: 'Soft Horns',
    path: '- Second Artist/Brass & Poly/Soft Horns.80p',
    keyMode: 3,
    assignMode: 3,
    isFactory: true,
  });
  out.push({ name: 'My Lead', path: 'My Lead.80p', keyMode: 0, assignMode: 0, tags: ['Lead'] });
  out.push({
    name: 'Night Pad',
    path: 'Live Set/Night Pad.80p',
    keyMode: 3,
    assignMode: 3,
    tags: ['Pad & Strings'],
  });
  out.push({ name: 'Song Intro', path: 'Live Set/Song Intro.80p', keyMode: 1, assignMode: 3 });
  out.push({ name: 'Init', path: 'builtin:init', isBuiltin: true });
  return out;
}

const nameOf = (library: readonly Synth80PresetEntry[], path: string) =>
  library.find((e) => e.path === path)?.name ?? path;

export function createDemoSnapshot(): InstanceSnapshot {
  const patches = buildLibrary();
  const state: Synth80State = {
    presetMeta: DEMO_META,
    library: { patches },
    current: { path: 'Lead/Sync Lead.80p', name: 'Sync Lead' },
    favorites: ['Pad & Strings/Warm Strings.80p', 'My Lead.80p'],
    recent: ['Lead/Sync Lead.80p', 'Bass/Rubber Bass.80p'],
    restore: null,
    fxMeta: { types: DEMO_FX_TYPES },
  };
  return {
    instanceId: DEMO_INSTANCE_ID,
    instanceShortId: DEMO_SHORT_ID,
    schemaHash: 'demo-synth80-v1',
    compact: false,
    meterLayout: { levelFields: ['outPeakL', 'outPeakR'], spectrumBins: 0 },
    params: editorDemoParams(),
    state: state as unknown as InstanceSnapshot['state'],
  };
}

/** The demo plugin's restore point (the plugin keeps the whole sound; the demo only its ref). */
let demoRestore: { path: string | null; name: string } | null = null;

export function demoInvokeCommand(
  request: { command: string; args: unknown },
  raw: JsonObject,
): JsonObject | null {
  const state = raw as unknown as Synth80State;
  const args = (request.args ?? {}) as Record<string, unknown>;
  const path = typeof args.path === 'string' ? args.path : '';
  const patches = state.library?.patches ?? [];
  switch (request.command) {
    case 'synth80.loadPatch':
      if (!patches.some((e) => e.path === path)) return null;
      return { current: { path, name: nameOf(patches, path) } };
    case 'synth80.setFavorite': {
      const favs = (state.favorites ?? []).filter((p) => p !== path);
      return { favorites: args.favorite === true ? [...favs, path] : favs };
    }
    case 'synth80.addRecent': {
      const limit = state.presetMeta?.recentLimit ?? 30;
      return { recent: [path, ...(state.recent ?? []).filter((p) => p !== path)].slice(0, limit) };
    }
    case 'synth80.captureRestore':
      demoRestore = { ...state.current };
      return { restore: { name: state.current?.name ?? '' } };
    case 'synth80.restore':
      return demoRestore ? { current: { ...demoRestore } } : null;
    case 'synth80.discardRestore':
      demoRestore = null;
      return { restore: null };
    case 'synth80.setTags': {
      const entry = patches.find((e) => e.path === path);
      if (!entry || entry.isBuiltin || entry.isReadOnly) return null;
      const tags = Array.isArray(args.tags) ? (args.tags as string[]) : null;
      const next = patches.map((e) => {
        if (e.path !== path) return e;
        const { tags: _old, ...rest } = e;
        return tags ? { ...rest, tags } : rest;
      });
      return { library: { ...state.library, patches: next } } as unknown as JsonObject;
    }
    default:
      // loadTone / setNavScope change the sound or ◀▶ only.
      return null;
  }
}

export const synth80Demo: DemoInstance = {
  info: DEMO_INFO,
  createSnapshot: createDemoSnapshot,
  formatDisplayText: formatEditorText,
  tick: ({ tSec }) => {
    const body = -16 + 4 * Math.sin(tSec * 1.3) + (Math.random() - 0.5) * 2;
    return { levels: [body, body - 0.8] };
  },
  invokeCommand: (request, state) => demoInvokeCommand(request, state),
};
