import { useMemo } from 'react';
import { useActiveInstance, useInstanceState, useInvokeCommand } from '../../core';
import type { CommandRequest } from '../../protocol/types';
import {
  type BrowserUi,
  type LoadTarget,
  noteLoadedForRecent,
  syncNavScope,
  useBrowserUi,
  useSynth80BrowserStore,
} from './browserStore';
import {
  type BrowserFilter,
  type BrowserItem,
  buildBrowserItems,
  buildSourceGroups,
  compileRules,
  countWith,
  duplicateNameHints,
  type FilterContext,
  filterItems,
  isFilterActive,
  type KeyModeGroup,
  type PresetRules,
  type SourceGroup,
  type SourceSelection,
  toggleTag as toggledTags,
} from './presetModel';
import { readSynth80State, type Synth80View } from './state';

// Everything the browser views show and do, from the instance state and the per-instance UI state.

export interface BrowserController {
  instanceId: string;
  disabled: boolean;
  state: Synth80View;
  rules: PresetRules;
  ui: BrowserUi;
  items: readonly BrowserItem[];
  /** The filtered rows. */
  list: readonly BrowserItem[];
  ctx: FilterContext;
  groups: readonly SourceGroup[];
  hints: ReadonlyMap<string, string>;
  byPath: ReadonlyMap<string, BrowserItem>;
  filterActive: boolean;
  count: (patch: Partial<BrowserFilter>) => number;
  setFilter: (patch: Partial<BrowserFilter>) => void;
  resetFilter: () => void;
  pickSource: (source: SourceSelection) => void;
  toggleTagFilter: (tag: string) => void;
  toggleKeyMode: (mode: KeyModeGroup) => void;
  setLoadTarget: (target: LoadTarget) => void;
  toggleExpanded: (key: string) => void;
  /** A row's tap: the patch, or with LOAD TO Upper / Lower that patch's tone. */
  load: (item: BrowserItem) => void;
  loadTone: (item: BrowserItem, source: 'upper' | 'lower') => void;
  toggleFavorite: (path: string) => void;
  setTags: (path: string, tags: string[] | null) => void;
  toggleTag: (item: BrowserItem, tag: string) => void;
  restore: () => void;
}

export function useBrowser(): BrowserController {
  const { info, missing } = useActiveInstance();
  const instanceId = info?.instanceId ?? '';
  const rawState = useInstanceState();
  const invokeCommand = useInvokeCommand();
  const ui = useBrowserUi(instanceId);
  const store = useSynth80BrowserStore;

  const state = useMemo(() => readSynth80State(rawState), [rawState]);
  const rules = useMemo(() => compileRules(state.presetMeta), [state.presetMeta]);
  const items = useMemo(() => buildBrowserItems(state.patches, rules), [state.patches, rules]);
  const byPath = useMemo(() => new Map(items.map((item) => [item.path, item])), [items]);
  const ctx = useMemo<FilterContext>(
    () => ({ favorites: new Set(state.favorites), recent: state.recent }),
    [state.favorites, state.recent],
  );
  const list = useMemo(
    () => filterItems(items, ui.filter, ctx, ui.sticky),
    [items, ui.filter, ctx, ui.sticky],
  );
  const groups = useMemo(() => buildSourceGroups(items, rules), [items, rules]);
  const hints = useMemo(() => duplicateNameHints(items, rules), [items, rules]);

  const invoke = (request: CommandRequest) => {
    if (!missing) invokeCommand(request);
  };
  const update = (patch: Partial<BrowserUi>) => store.getState().update(instanceId, patch);
  const setFilter = (patch: Partial<BrowserFilter>) =>
    store.getState().setFilter(instanceId, patch);
  const filterActive = isFilterActive(ui.filter);

  const pick = (path: string) =>
    update({ selected: path, sticky: ui.sticky === path ? ui.sticky : null });

  return {
    instanceId,
    disabled: missing,
    state,
    rules,
    ui,
    items,
    list,
    ctx,
    groups,
    hints,
    byPath,
    filterActive,
    count: (patch) => countWith(items, ui.filter, ctx, patch),
    setFilter,
    resetFilter: () =>
      setFilter({ source: { kind: 'all' }, query: '', tags: [], untagged: false, keyModes: [] }),
    pickSource: (source) => setFilter({ source }),
    toggleTagFilter: (tag) =>
      setFilter({
        tags: ui.filter.tags.includes(tag)
          ? ui.filter.tags.filter((t) => t !== tag)
          : [...ui.filter.tags, tag],
        untagged: false,
      }),
    toggleKeyMode: (mode) =>
      setFilter({
        keyModes: ui.filter.keyModes.includes(mode)
          ? ui.filter.keyModes.filter((m) => m !== mode)
          : [...ui.filter.keyModes, mode],
      }),
    setLoadTarget: (loadTarget) => update({ loadTarget }),
    toggleExpanded: (key) =>
      update({
        expanded: ui.expanded.includes(key)
          ? ui.expanded.filter((k) => k !== key)
          : [...ui.expanded, key],
      }),
    load: (item) => {
      if (ui.loadTarget === 'patch') {
        // ◀▶ / MIDI CC follow the filtered rows, as when loading from the plugin's browser.
        syncNavScope(instanceId, filterActive ? list.map((i) => i.path) : null, invoke);
        invoke({ command: 'synth80.loadPatch', args: { path: item.path } });
        noteLoadedForRecent(item.path, invoke);
        pick(item.path);
        return;
      }
      const source = ui.loadTarget === 'lower' && !item.isWhole ? 'lower' : 'upper';
      invoke({
        command: 'synth80.loadTone',
        args: { path: item.path, source, slot: ui.loadTarget },
      });
      pick(item.path);
    },
    loadTone: (item, source) => {
      const slot = ui.loadTarget === 'lower' ? 'lower' : 'upper';
      invoke({ command: 'synth80.loadTone', args: { path: item.path, source, slot } });
      pick(item.path);
    },
    toggleFavorite: (path) =>
      invoke({
        command: 'synth80.setFavorite',
        args: { path, favorite: !ctx.favorites.has(path) },
      }),
    setTags: (path, tags) => {
      invoke({ command: 'synth80.setTags', args: { path, tags } });
      update({ sticky: path, selected: path });
    },
    toggleTag: (item, tag) => {
      invoke({
        command: 'synth80.setTags',
        args: { path: item.path, tags: toggledTags(item.tags, tag, rules) },
      });
      update({ sticky: item.path, selected: item.path });
    },
    restore: () => invoke({ command: 'synth80.restore', args: {} }),
  };
}
