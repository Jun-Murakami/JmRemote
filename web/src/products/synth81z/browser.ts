import { useMemo } from 'react';
import { useActiveInstance, useInstanceState, useInvokeCommand } from '../../core';
import type { CommandRequest } from '../../protocol/types';
import {
  type BrowserCommands,
  type BrowserController,
  useBrowserController,
} from '../presetBrowser/controller';
import type { BrowserTheme } from '../presetBrowser/parts';
import { readMixer } from './mixer/model';
import { kindOfMode, type PresetKind, readSynth81zState, type Synth81zView } from './state';

// Synth81Z's lists for the shared preset browser: Voices (.81v) in SINGLE, Performances (.81p) in
// PERFORMANCE, as the plugin's PresetBar and browser. Each list keeps its own filter on the phone
// (as the plugin's browser). No LOAD TO and no MODE chips (Synth-80's).

/** The plugin's browser colours: the TX81Z red highlight, amber ★ and tags. */
export const SYNTH81Z_BROWSER_THEME: BrowserTheme = {
  accent: '#d82332',
  accentLine: '#f55c5c',
  accentInk: '#ffffff',
  accentRgb: '216, 35, 50',
  star: '#ffab00',
  tagText: '#ffd37a',
  tagKey: '#ffbf40',
  tagInk: '#1f1400',
  tagRgb: '255, 171, 0',
};

export function synth81zCommands(kind: PresetKind): BrowserCommands {
  return {
    load: (path) => ({ command: 'synth81z.loadPreset', args: { kind, path } }),
    setFavorite: (path, favorite) => ({
      command: 'synth81z.setFavorite',
      args: { kind, path, favorite },
    }),
    addRecent: (path) => ({ command: 'synth81z.addRecent', args: { kind, path } }),
    setNavScope: (paths) => ({ command: 'synth81z.setNavScope', args: { kind, paths } }),
    setTags: (path, tags) => ({ command: 'synth81z.setTags', args: { kind, path, tags } }),
    captureRestore: () => ({ command: 'synth81z.captureRestore', args: {} }),
    restore: () => ({ command: 'synth81z.restore', args: {} }),
    discardRestore: () => ({ command: 'synth81z.discardRestore', args: {} }),
  };
}

const COMMANDS: Readonly<Record<PresetKind, BrowserCommands>> = {
  voice: synth81zCommands('voice'),
  performance: synth81zCommands('performance'),
};
const FEATURES = { loadTo: false, keyModes: false };
/** Picking a part's voice: no restore point (the part changes, not the plugin's sound). */
const PICKER_FEATURES = { loadTo: false, keyModes: false, restore: false };
const NOUNS: Readonly<Record<PresetKind, { one: string; many: string }>> = {
  voice: { one: 'voice', many: 'voices' },
  performance: { one: 'performance', many: 'performances' },
};

export interface Synth81zBrowser {
  view: Synth81zView;
  kind: PresetKind;
  b: BrowserController;
  invoke: (request: CommandRequest) => void;
  disabled: boolean;
}

/** The list of the plugin's current mode. */
export function useSynth81zBrowser(): Synth81zBrowser {
  const { info, missing } = useActiveInstance();
  const instanceId = info?.instanceId ?? '';
  const rawState = useInstanceState();
  const invokeCommand = useInvokeCommand();
  const view = useMemo(() => readSynth81zState(rawState), [rawState]);
  const kind = kindOfMode(view.mode);
  const list = view[kind];
  const listState = useMemo(
    () => ({
      current: list.current,
      // A restore point belongs to the mode it was made in (the plugin refuses the other).
      restore: view.restore?.kind === kind ? { name: view.restore.name } : null,
      accessError: list.accessError,
    }),
    [list.current, list.accessError, view.restore, kind],
  );
  const invoke = (request: CommandRequest) => {
    if (!missing) invokeCommand(request);
  };
  const b = useBrowserController({
    instanceId,
    uiKey: `${instanceId}:${kind}`,
    disabled: missing,
    meta: view.presetMeta,
    entries: list.presets,
    favorites: list.favorites,
    recent: list.recent,
    state: listState,
    features: FEATURES,
    noun: NOUNS[kind],
    commands: COMMANDS[kind],
    invoke,
  });
  return { view, kind, b, invoke, disabled: missing };
}

/**
 * The Voice list as a picker for a Performance part (the mixer's "Open Browser"): the same list,
 * filters and ★ as the SINGLE browser, its mark on the part's voice, no Restore; a tap loads the
 * voice into the part (synth81z.loadPartVoice) and `onPicked` closes the browser.
 */
export function useSynth81zPartVoicePicker(part: number, onPicked: () => void): BrowserController {
  const { info, missing } = useActiveInstance();
  const instanceId = info?.instanceId ?? '';
  const rawState = useInstanceState();
  const invokeCommand = useInvokeCommand();
  const view = useMemo(() => readSynth81zState(rawState), [rawState]);
  const mixer = useMemo(() => readMixer(rawState?.mixer), [rawState]);
  const target = mixer?.parts[part];
  const list = view.voice;
  const listState = useMemo(
    () => ({
      current: { path: target?.path ?? null, name: target?.name ?? '' },
      restore: null,
      accessError: list.accessError,
    }),
    [target?.path, target?.name, list.accessError],
  );
  const invoke = (request: CommandRequest) => {
    if (!missing) invokeCommand(request);
  };
  const b = useBrowserController({
    instanceId,
    uiKey: `${instanceId}:voice`,
    disabled: missing || mixer === null,
    meta: view.presetMeta,
    entries: list.presets,
    favorites: list.favorites,
    recent: list.recent,
    state: listState,
    features: PICKER_FEATURES,
    noun: NOUNS.voice,
    commands: COMMANDS.voice,
    invoke,
  });
  return {
    ...b,
    load: (item) => {
      if (!mixer) return;
      invoke({
        command: 'synth81z.loadPartVoice',
        args: { generation: mixer.generation, part, path: item.path },
      });
      onPicked();
    },
  };
}
