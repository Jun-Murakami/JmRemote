import { useMemo } from 'react';
import type { CommandRequest } from '../../protocol/types';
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
  type PresetEntry,
  type PresetMeta,
  type PresetRules,
  type SourceGroup,
  type SourceSelection,
  toggleTag as toggledTags,
} from './model';
import {
  type BrowserUi,
  type LoadTarget,
  noteLoadedForRecent,
  syncNavScope,
  useBrowserUi,
  usePresetBrowserStore,
} from './store';

// Everything the browser views show and do, from one list of a product (its entries, ★, Recent,
// the loaded preset and the restore point) and the phone's UI state for that list. The product
// says which commands its plugin takes; the views are the same for Synth-80 and Synth81Z.

/** The plugin's commands for one list. */
export interface BrowserCommands {
  load: (path: string) => CommandRequest;
  /** Synth-80's LOAD TO Upper / Lower: a patch's tone into a slot of the current patch. */
  loadTone?: (path: string, source: 'upper' | 'lower', slot: 'upper' | 'lower') => CommandRequest;
  setFavorite: (path: string, favorite: boolean) => CommandRequest;
  addRecent: (path: string) => CommandRequest;
  setNavScope: (paths: string[] | null) => CommandRequest;
  setTags: (path: string, tags: string[] | null) => CommandRequest;
  captureRestore: () => CommandRequest;
  restore: () => CommandRequest;
  discardRestore: () => CommandRequest;
}

/** What the views need to know about the list beyond its rows. */
export interface BrowserListState {
  current: { path: string | null; name: string };
  restore: { name: string } | null;
  accessError: boolean;
}

/** One list of a product, as the product reads it from its state. */
export interface BrowserSource {
  instanceId: string;
  /** Keys the phone's UI state for this list (see store.ts). */
  uiKey: string;
  disabled: boolean;
  meta: PresetMeta | undefined;
  entries: readonly PresetEntry[];
  favorites: readonly string[];
  recent: readonly string[];
  state: BrowserListState;
  /** LOAD TO (Synth-80's tones) and the MODE chips (Synth-80's Key Mode). */
  features: {
    loadTo: boolean;
    keyModes: boolean;
    /**
     * The phone's restore point and its Restore button (default on). Off for a browser that only
     * picks a preset for something else (Synth81Z: a voice for a Performance part).
     */
    restore?: boolean;
  };
  /** What a row is, in messages ("No patches match these filters."). */
  noun: { one: string; many: string };
  commands: BrowserCommands;
  invoke: (request: CommandRequest) => void;
}

export interface BrowserController {
  instanceId: string;
  uiKey: string;
  disabled: boolean;
  state: BrowserListState;
  features: BrowserSource['features'];
  noun: BrowserSource['noun'];
  commands: BrowserCommands;
  invoke: (request: CommandRequest) => void;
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
  /** Source, tags and Key Modes back to all (the search stays). */
  clearFilters: () => void;
  resetFilter: () => void;
  pickSource: (source: SourceSelection) => void;
  toggleTagFilter: (tag: string) => void;
  toggleKeyMode: (mode: KeyModeGroup) => void;
  setLoadTarget: (target: LoadTarget) => void;
  toggleExpanded: (key: string) => void;
  /** A row's tap: the preset, or with LOAD TO Upper / Lower that patch's tone. */
  load: (item: BrowserItem) => void;
  loadTone: (item: BrowserItem, source: 'upper' | 'lower') => void;
  toggleFavorite: (path: string) => void;
  setTags: (path: string, tags: string[] | null) => void;
  toggleTag: (item: BrowserItem, tag: string) => void;
  restore: () => void;
}

export function useBrowserController(source: BrowserSource): BrowserController {
  const { uiKey, invoke, commands, features } = source;
  const ui = useBrowserUi(uiKey);
  const store = usePresetBrowserStore;

  const rules = useMemo(() => compileRules(source.meta), [source.meta]);
  const items = useMemo(() => buildBrowserItems(source.entries, rules), [source.entries, rules]);
  const byPath = useMemo(() => new Map(items.map((item) => [item.path, item])), [items]);
  const ctx = useMemo<FilterContext>(
    () => ({ favorites: new Set(source.favorites), recent: source.recent }),
    [source.favorites, source.recent],
  );
  const list = useMemo(
    () => filterItems(items, ui.filter, ctx, ui.sticky),
    [items, ui.filter, ctx, ui.sticky],
  );
  const groups = useMemo(() => buildSourceGroups(items, rules), [items, rules]);
  const hints = useMemo(() => duplicateNameHints(items, rules), [items, rules]);

  const update = (patch: Partial<BrowserUi>) => store.getState().update(uiKey, patch);
  const setFilter = (patch: Partial<BrowserFilter>) => store.getState().setFilter(uiKey, patch);
  const filterActive = isFilterActive(ui.filter);
  const loadTarget: LoadTarget = features.loadTo ? ui.loadTarget : 'patch';

  const pick = (path: string) =>
    update({ selected: path, sticky: ui.sticky === path ? ui.sticky : null });
  const loadToneInto = (item: BrowserItem, from: 'upper' | 'lower', slot: 'upper' | 'lower') => {
    if (!commands.loadTone) return;
    invoke(commands.loadTone(item.path, from, slot));
    pick(item.path);
  };

  return {
    instanceId: source.instanceId,
    uiKey,
    disabled: source.disabled,
    state: source.state,
    features,
    noun: source.noun,
    commands,
    invoke,
    rules,
    ui: loadTarget === ui.loadTarget ? ui : { ...ui, loadTarget },
    items,
    list,
    ctx,
    groups,
    hints,
    byPath,
    filterActive,
    count: (patch) => countWith(items, ui.filter, ctx, patch),
    setFilter,
    clearFilters: () =>
      setFilter({ source: { kind: 'all' }, tags: [], untagged: false, keyModes: [] }),
    resetFilter: () =>
      setFilter({ source: { kind: 'all' }, query: '', tags: [], untagged: false, keyModes: [] }),
    pickSource: (picked) => setFilter({ source: picked }),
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
    setLoadTarget: (target) => update({ loadTarget: target }),
    toggleExpanded: (key) =>
      update({
        expanded: ui.expanded.includes(key)
          ? ui.expanded.filter((k) => k !== key)
          : [...ui.expanded, key],
      }),
    load: (item) => {
      if (loadTarget === 'patch') {
        // ◀▶ / MIDI CC follow the filtered rows, as when loading from the plugin's browser.
        syncNavScope(
          uiKey,
          filterActive ? list.map((i) => i.path) : null,
          commands.setNavScope,
          invoke,
        );
        invoke(commands.load(item.path));
        noteLoadedForRecent(commands.addRecent(item.path), invoke);
        pick(item.path);
        return;
      }
      loadToneInto(item, loadTarget === 'lower' && !item.isWhole ? 'lower' : 'upper', loadTarget);
    },
    loadTone: (item, from) => loadToneInto(item, from, loadTarget === 'lower' ? 'lower' : 'upper'),
    toggleFavorite: (path) => invoke(commands.setFavorite(path, !ctx.favorites.has(path))),
    setTags: (path, tags) => {
      invoke(commands.setTags(path, tags));
      update({ sticky: path, selected: path });
    },
    toggleTag: (item, tag) => {
      invoke(commands.setTags(item.path, toggledTags(item.tags, tag, rules)));
      update({ sticky: item.path, selected: item.path });
    },
    restore: () => invoke(commands.restore()),
  };
}
