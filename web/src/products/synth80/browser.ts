import { useMemo } from 'react';
import { useActiveInstance, useInstanceState, useInvokeCommand } from '../../core';
import type { CommandRequest } from '../../protocol/types';
import {
  type BrowserCommands,
  type BrowserController,
  useBrowserController,
} from '../presetBrowser/controller';
import { readSynth80State } from './state';

// Synth-80's list for the shared preset browser: its one library of patches, LOAD TO (a patch's
// tone into the current patch) and the MODE chips (Key Mode), with the synth80.* commands.

export const SYNTH80_COMMANDS: BrowserCommands = {
  load: (path) => ({ command: 'synth80.loadPatch', args: { path } }),
  loadTone: (path, source, slot) => ({ command: 'synth80.loadTone', args: { path, source, slot } }),
  setFavorite: (path, favorite) => ({ command: 'synth80.setFavorite', args: { path, favorite } }),
  addRecent: (path) => ({ command: 'synth80.addRecent', args: { path } }),
  setNavScope: (paths) => ({ command: 'synth80.setNavScope', args: { paths } }),
  setTags: (path, tags) => ({ command: 'synth80.setTags', args: { path, tags } }),
  captureRestore: () => ({ command: 'synth80.captureRestore', args: {} }),
  restore: () => ({ command: 'synth80.restore', args: {} }),
  discardRestore: () => ({ command: 'synth80.discardRestore', args: {} }),
};

const FEATURES = { loadTo: true, keyModes: true };
const NOUN = { one: 'patch', many: 'patches' };

export function useSynth80Browser(): BrowserController {
  const { info, missing } = useActiveInstance();
  const instanceId = info?.instanceId ?? '';
  const rawState = useInstanceState();
  const invokeCommand = useInvokeCommand();
  const state = useMemo(() => readSynth80State(rawState), [rawState]);
  const listState = useMemo(
    () => ({ current: state.current, restore: state.restore, accessError: state.accessError }),
    [state.current, state.restore, state.accessError],
  );
  return useBrowserController({
    instanceId,
    uiKey: instanceId,
    disabled: missing,
    meta: state.presetMeta,
    entries: state.patches,
    favorites: state.favorites,
    recent: state.recent,
    state: listState,
    features: FEATURES,
    noun: NOUN,
    commands: SYNTH80_COMMANDS,
    invoke: (request: CommandRequest) => {
      if (!missing) invokeCommand(request);
    },
  });
}
