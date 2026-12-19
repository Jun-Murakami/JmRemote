import { create } from 'zustand';
import type { CommandRequest } from '../../protocol/types';
import { type BrowserFilter, EMPTY_FILTER } from './model';

// The phone browser's own state per list (the filter, LOAD TO, the picked row, open source
// folders), kept while the app runs so going back to the list and in again finds it as it was. A
// list is keyed by its `uiKey`: the instance (Synth-80), or the instance and the preset kind
// (Synth81Z's Voice and Performance lists keep their own filters, as the plugin's browser does).
// The plugin keeps what is shared (the library, ★, Recent, the loaded preset, the restore point).

export type LoadTarget = 'patch' | 'upper' | 'lower';

export interface BrowserUi {
  filter: BrowserFilter;
  loadTarget: LoadTarget;
  /** The row last tapped (its details in the status line). */
  selected: string | null;
  /** A row whose tags were just edited stays in the list until another row is picked. */
  sticky: string | null;
  /** Source keys whose folders are shown. */
  expanded: string[];
}

const DEFAULT_UI: BrowserUi = {
  filter: EMPTY_FILTER,
  loadTarget: 'patch',
  selected: null,
  sticky: null,
  expanded: [],
};

interface BrowserStore {
  byKey: Record<string, BrowserUi>;
  update: (uiKey: string, patch: Partial<BrowserUi>) => void;
  setFilter: (uiKey: string, patch: Partial<BrowserFilter>) => void;
}

export const usePresetBrowserStore = create<BrowserStore>((set) => ({
  byKey: {},
  update: (uiKey, patch) =>
    set((s) => ({
      byKey: {
        ...s.byKey,
        [uiKey]: { ...(s.byKey[uiKey] ?? DEFAULT_UI), ...patch },
      },
    })),
  setFilter: (uiKey, patch) =>
    set((s) => {
      const cur = s.byKey[uiKey] ?? DEFAULT_UI;
      const filter = { ...cur.filter, ...patch };
      // Choosing tags leaves "Untagged", and the other way round.
      if (patch.tags && patch.tags.length > 0) filter.untagged = false;
      if (patch.untagged) filter.tags = [];
      return { byKey: { ...s.byKey, [uiKey]: { ...cur, filter, sticky: null } } };
    }),
}));

export function useBrowserUi(uiKey: string): BrowserUi {
  return usePresetBrowserStore((s) => s.byKey[uiKey] ?? DEFAULT_UI);
}

// ---- Recent ------------------------------------------------------------------------------------

/** As the plugins' recentTracker: a preset loaded from the phone that stays 15 s goes to Recent. */
export const RECENT_DWELL_MS = 15_000;

let recentTimer: ReturnType<typeof setTimeout> | null = null;

/** `addRecent` is the plugin's command that puts the loaded preset first in Recent. */
export function noteLoadedForRecent(
  addRecent: CommandRequest,
  invoke: (request: CommandRequest) => void,
): void {
  if (recentTimer !== null) clearTimeout(recentTimer);
  recentTimer = setTimeout(() => {
    recentTimer = null;
    invoke(addRecent);
  }, RECENT_DWELL_MS);
}

export function cancelRecentTimer(): void {
  if (recentTimer !== null) clearTimeout(recentTimer);
  recentTimer = null;
}

// ---- ◀▶ scope ----------------------------------------------------------------------------------

/** A phone message is at most 64 KB; a scope that would not fit is not sent (◀▶ stays library-wide). */
const MAX_SCOPE_CHARS = 48_000;
const lastScopeKey = new Map<string, string>();

/**
 * Before a load from the list, the plugin's ◀▶ / MIDI CC range follows the filtered rows (as in
 * the plugin's browser); no filter means the whole library. Sent only when it changed.
 */
export function syncNavScope(
  uiKey: string,
  paths: readonly string[] | null,
  request: (paths: string[] | null) => CommandRequest,
  invoke: (request: CommandRequest) => void,
): void {
  let scope: string[] | null = paths ? [...paths] : null;
  if (scope && scope.reduce((n, p) => n + p.length + 3, 0) > MAX_SCOPE_CHARS) scope = null;
  const key = scope ? scope.join('\n') : '';
  if (lastScopeKey.get(uiKey) === key) return;
  lastScopeKey.set(uiKey, key);
  invoke(request(scope));
}

export function resetBrowserStoreForTest(): void {
  usePresetBrowserStore.setState({ byKey: {} });
  lastScopeKey.clear();
  cancelRecentTimer();
}
