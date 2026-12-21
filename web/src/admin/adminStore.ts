import { listen } from '@tauri-apps/api/event';
import { create } from 'zustand';
import { orderInstances } from '../core/instanceOrder';
import { HUB_CHANGED_EVENT, hubApi, type HubView } from './hubApi';

/** Fallback refresh interval; changes normally arrive through the hub-changed event. */
const POLL_MS = 2000;

export interface AdminState {
  view: HubView | null;
  /** Why the last command failed; cleared when the next command starts. */
  commandError: string | null;
  /** Why the window cannot read the hub's state; cleared by the next successful refresh. */
  syncError: string | null;
  /** A command is running (buttons are disabled meanwhile). */
  busy: boolean;
  refresh: () => Promise<void>;
  /** Runs a hub command, then refreshes. */
  run: (action: () => Promise<unknown>) => Promise<void>;
  /**
   * A drag in the Plugins panel: shows the new order at once (so the row does not jump back while
   * the hub answers), then has the hub apply it, save it and send it to every phone.
   */
  reorderPlugins: (instanceIds: readonly string[]) => Promise<void>;
}

function message(e: unknown): string {
  if (typeof e === 'string') return e;
  if (e instanceof Error) return e.message;
  return String(e);
}

export const useAdminStore = create<AdminState>((set, get) => ({
  view: null,
  commandError: null,
  syncError: null,
  busy: false,
  refresh: async () => {
    try {
      const view = await hubApi.view();
      set({ view, syncError: null });
    } catch (e) {
      set({ syncError: message(e) });
    }
  },
  run: async (action) => {
    set({ busy: true, commandError: null });
    try {
      await action();
    } catch (e) {
      set({ commandError: message(e) });
    } finally {
      set({ busy: false });
      await get().refresh();
    }
  },
  reorderPlugins: async (instanceIds) => {
    const view = get().view;
    const status = view?.status;
    if (!view || !status) return;
    const instances = orderInstances(status.instances, instanceIds);
    if (instances.every((inst, i) => inst === status.instances[i])) return;
    set({ view: { ...view, status: { ...status, instances } } });
    await get().run(() => hubApi.reorderPlugins(instances.map((inst) => inst.instanceId)));
  },
}));

let started = false;

/**
 * Starts keeping the store in sync with the hub: an immediate refresh, a refresh on every
 * hub-changed event, and a slow poll as a safety net. Called once from main.tsx (not from an
 * effect), so the sync lives as long as the window.
 */
export async function startAdminSync(): Promise<void> {
  if (started) return;
  started = true;
  const { refresh } = useAdminStore.getState();
  await refresh();
  await listen(HUB_CHANGED_EVENT, () => {
    void refresh();
  });
  window.setInterval(() => {
    void refresh();
  }, POLL_MS);
}
