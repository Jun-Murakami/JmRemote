import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...args: unknown[]) => invoke(...args) }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => {}) }));

const { useAdminStore } = await import('../adminStore');
const { hubApi } = await import('../hubApi');
import type { HubView } from '../hubApi';

const view: HubView = {
  running: true,
  error: null,
  status: null,
  interfaces: [{ name: 'Wi-Fi', ip: '192.168.11.3', netmask: '255.255.255.0' }],
  preferredInterface: null,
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
