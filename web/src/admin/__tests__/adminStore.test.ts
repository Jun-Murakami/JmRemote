import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...args: unknown[]) => invoke(...args) }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => {}) }));

const { useAdminStore } = await import('../adminStore');
const { hubApi } = await import('../hubApi');
import type { AdminStatus, HubView } from '../hubApi';

const view: HubView = {
  running: true,
  error: null,
  status: null,
  interfaces: [{ name: 'Wi-Fi', ip: '192.168.11.3', netmask: '255.255.255.0' }],
  preferredInterface: null,
  loginStart: 'off',
  platform: 'windows',
};

describe('admin store', () => {
  beforeEach(() => {
    invoke.mockReset();
    useAdminStore.setState({ view: null, commandError: null, syncError: null, busy: false });
  });

  it('refresh loads the hub view', async () => {
    invoke.mockResolvedValueOnce(view);
    await useAdminStore.getState().refresh();
    expect(invoke.mock.calls[0][0]).toBe('hub_view');
    expect(useAdminStore.getState().view).toEqual(view);
  });

  it('run executes the command, then refreshes, and the refresh does not hide the error', async () => {
    invoke.mockRejectedValueOnce('This request has expired or was already handled.').mockResolvedValueOnce(view);
    await useAdminStore.getState().run(() => hubApi.approve('req-1', true, true));
    expect(invoke.mock.calls[0].slice(0, 2)).toEqual([
      'approve_device',
      { requestId: 'req-1', remember: true, replace: true },
    ]);
    expect(invoke.mock.calls[1][0]).toBe('hub_view');
    expect(useAdminStore.getState().commandError).toBe('This request has expired or was already handled.');
    expect(useAdminStore.getState().syncError).toBeNull();
    expect(useAdminStore.getState().busy).toBe(false);
  });
});

describe('reordering plugins', () => {
  const plugin = (instanceId: string) =>
    ({ instanceId, pluginName: instanceId.toUpperCase() }) as AdminStatus['instances'][number];
  const withPlugins = (ids: string[]): HubView => ({
    ...view,
    status: { instances: ids.map(plugin) } as AdminStatus,
  });

  beforeEach(() => {
    invoke.mockReset();
    useAdminStore.setState({ view: withPlugins(['a', 'b', 'c']), commandError: null, syncError: null, busy: false });
  });

  it('shows the new order at once, then sends it to the hub and refreshes', async () => {
    let orderWhileSending: string[] = [];
    invoke.mockImplementationOnce(async () => {
      orderWhileSending = useAdminStore.getState().view?.status?.instances.map((i) => i.instanceId) ?? [];
    });
    invoke.mockResolvedValueOnce(withPlugins(['c', 'a', 'b']));
    await useAdminStore.getState().reorderPlugins(['c', 'a', 'b']);
    expect(orderWhileSending).toEqual(['c', 'a', 'b']);
    expect(invoke.mock.calls[0].slice(0, 2)).toEqual(['reorder_plugins', { instanceIds: ['c', 'a', 'b'] }]);
    expect(invoke.mock.calls[1][0]).toBe('hub_view');
  });

  it('sends nothing when the order is unchanged', async () => {
    await useAdminStore.getState().reorderPlugins(['a', 'b', 'c']);
    expect(invoke).not.toHaveBeenCalled();
  });

  it('keeps a plugin that connected during the drag, after the others', async () => {
    useAdminStore.setState({ view: withPlugins(['a', 'b', 'c', 'new']) });
    invoke.mockResolvedValue(withPlugins(['b', 'a', 'c', 'new']));
    await useAdminStore.getState().reorderPlugins(['b', 'a', 'c']);
    expect(invoke.mock.calls[0][1]).toEqual({ instanceIds: ['b', 'a', 'c', 'new'] });
  });

  it('a refused reorder shows the error and the hub order comes back with the refresh', async () => {
    invoke.mockRejectedValueOnce('The hub is not running.').mockResolvedValueOnce(withPlugins(['a', 'b', 'c']));
    await useAdminStore.getState().reorderPlugins(['b', 'a', 'c']);
    expect(useAdminStore.getState().commandError).toBe('The hub is not running.');
    expect(useAdminStore.getState().view?.status?.instances.map((i) => i.instanceId)).toEqual(['a', 'b', 'c']);
  });
});

describe('sync errors', () => {
  it('a failed refresh is reported and cleared by the next successful one', async () => {
    invoke.mockReset();
    invoke.mockRejectedValueOnce('hub gone').mockResolvedValueOnce(view);
    await useAdminStore.getState().refresh();
    expect(useAdminStore.getState().syncError).toBe('hub gone');
    await useAdminStore.getState().refresh();
    expect(useAdminStore.getState().syncError).toBeNull();
  });
});

describe('hubApi commands exist in the Tauri app', () => {
  it('every command the window calls is registered in generate_handler!', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const mainRs = readFileSync(
      resolve(here, '../../../../hub/apps/hub-tauri/src/main.rs'),
      'utf8',
    );
    const handler = /generate_handler!\[([^\]]*)\]/.exec(mainRs);
    expect(handler).not.toBeNull();
    const registered = new Set(handler![1].split(',').map((s) => s.trim()).filter(Boolean));

    const apiSource = readFileSync(resolve(here, '../hubApi.ts'), 'utf8');
    const called = [...apiSource.matchAll(/invoke<[^>]*>\('([a-z_]+)'/g)].map((m) => m[1]);
    expect(called.length).toBeGreaterThan(5);
    for (const cmd of called) expect(registered).toContain(cmd);
  });
});
