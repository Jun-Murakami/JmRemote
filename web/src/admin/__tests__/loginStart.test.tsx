// @vitest-environment jsdom
//
// "Start at login" at the bottom left of the hub's window: the box shows what the OS says, and a
// hub the user has turned off in the OS gets a way to the OS's page instead of a second try.

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HubView } from '../hubApi';

const invoke = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({ invoke: (...args: unknown[]) => invoke(...args) }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => {}) }));

const { AdminApp } = await import('../AdminApp');
const { useAdminStore } = await import('../adminStore');

/** The hub as the OS answers it; a command changes it, and the window reads it back. */
let hub: HubView;
let container: HTMLDivElement;
let root: Root;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  invoke.mockReset();
  invoke.mockImplementation(async (command: string) => (command === 'hub_view' ? { ...hub } : undefined));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function open(loginStart: HubView['loginStart'], platform = 'windows') {
  hub = {
    running: false,
    error: null,
    status: null,
    interfaces: [],
    preferredInterface: null,
    loginStart,
    platform,
  };
  useAdminStore.setState({ view: { ...hub }, commandError: null, syncError: null, busy: false });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<AdminApp />));
}

const footer = () => container.querySelector('footer') as HTMLElement;
const box = () => footer().querySelector('input[type=checkbox]') as HTMLInputElement;
const button = (text: string) =>
  [...footer().querySelectorAll('button')].find((b) => b.textContent === text);

describe('Start at login', () => {
  it('comes first in the footer, before Quit, and is off unless the OS says otherwise', () => {
    open('off');
    expect(footer().textContent).toBe('Start at loginQuit JmRemote Hub');
    expect(box().checked).toBe(false);
  });

  it('asks the OS, then shows its answer rather than the click', async () => {
    open('off');
    await act(async () => box().click());
    expect(invoke).toHaveBeenCalledWith('set_login_start', { enabled: true });
    // The OS did not take it: the box does not pretend.
    expect(box().checked).toBe(false);

    hub.loginStart = 'on';
    await act(async () => useAdminStore.getState().refresh());
    expect(box().checked).toBe(true);

    await act(async () => box().click());
    expect(invoke).toHaveBeenCalledWith('set_login_start', { enabled: false });
  });

  it.each([
    ['windows', 'Turned off in Windows Settings'],
    ['macos', 'Not allowed in System Settings yet'],
  ])('leads to the page of the OS where the user turned it off (%s)', async (platform, text) => {
    open('blocked', platform);
    expect(box().checked).toBe(true);
    expect(footer().querySelector('[role=status]')?.textContent).toContain(text);
    await act(async () => button('Open Settings')?.click());
    expect(invoke).toHaveBeenCalledWith('open_login_settings');

    // Allowed there: the note goes away by itself.
    hub.loginStart = 'on';
    await act(async () => useAdminStore.getState().refresh());
    expect(footer().querySelector('[role=status]')).toBeNull();
    expect(box().checked).toBe(true);
  });

  it('cannot be ticked where the OS has no way to do it', () => {
    open('unsupported', 'macos');
    expect(box().disabled).toBe(true);
    expect(box().checked).toBe(false);
  });
});
