import { create } from 'zustand';
import type { CommandRequest } from '../../protocol/types';
import { type BrowserFilter, EMPTY_FILTER } from './presetModel';

// The phone browser's own state per instance (the filter, LOAD TO, the picked row, open source
// folders), kept while the app runs so going back to the list and in again finds it as it was.
// The plugin keeps what is shared (the library, ★, Recent, the loaded patch, the restore point).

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
  byInstance: Record<string, BrowserUi>;
  update: (instanceId: string, patch: Partial<BrowserUi>) => void;
  setFilter: (instanceId: string, patch: Partial<BrowserFilter>) => void;
}

export const useSynth80BrowserStore = create<BrowserStore>((set) => ({
  byInstance: {},
  update: (instanceId, patch) =>
    set((s) => ({
      byInstance: {
        ...s.byInstance,
        [instanceId]: { ...(s.byInstance[instanceId] ?? DEFAULT_UI), ...patch },
      },
    })),
  setFilter: (instanceId, patch) =>
    set((s) => {
      const cur = s.byInstance[instanceId] ?? DEFAULT_UI;
      const filter = { ...cur.filter, ...patch };
      // Choosing tags leaves "Untagged", and the other way round.
      if (patch.tags && patch.tags.length > 0) filter.untagged = false;
      if (patch.untagged) filter.tags = [];
      return { byInstance: { ...s.byInstance, [instanceId]: { ...cur, filter, sticky: null } } };
    }),
}));

export function useBrowserUi(instanceId: string): BrowserUi {
  return useSynth80BrowserStore((s) => s.byInstance[instanceId] ?? DEFAULT_UI);
}

// ---- Recent ------------------------------------------------------------------------------------

/** As Synth-80's recentTracker: a patch loaded from the phone that stays 15 s goes to Recent. */
export const RECENT_DWELL_MS = 15_000;

let recentTimer: ReturnType<typeof setTimeout> | null = null;

export function noteLoadedForRecent(path: string, invoke: (request: CommandRequest) => void): void {
  if (recentTimer !== null) clearTimeout(recentTimer);
  recentTimer = setTimeout(() => {
    recentTimer = null;
    invoke({ command: 'synth80.addRecent', args: { path } });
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
  instanceId: string,
  paths: readonly string[] | null,
  invoke: (request: CommandRequest) => void,
): void {
  let scope: string[] | null = paths ? [...paths] : null;
  if (scope && scope.reduce((n, p) => n + p.length + 3, 0) > MAX_SCOPE_CHARS) scope = null;
  const key = scope ? scope.join('\n') : '';
  if (lastScopeKey.get(instanceId) === key) return;
  lastScopeKey.set(instanceId, key);
  invoke({ command: 'synth80.setNavScope', args: { paths: scope } });
}

export function resetBrowserStoreForTest(): void {
  useSynth80BrowserStore.setState({ byInstance: {} });
  lastScopeKey.clear();
  cancelRecentTimer();
}
