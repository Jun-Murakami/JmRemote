// @vitest-environment jsdom
//
// The hub's window has no title bar on Windows: the header moves it and draws its buttons.

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const win = {
  isMaximized: vi.fn(async () => false),
  minimize: vi.fn(async () => {}),
  toggleMaximize: vi.fn(async () => {}),
  close: vi.fn(async () => {}),
};
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => win }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn(async () => undefined) }));
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => {}) }));

const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/159.0.0.0 Edg/159.0.0.0';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';
const LINUX = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Safari/605.1.15';

let container: HTMLDivElement;
let root: Root;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  win.isMaximized.mockResolvedValue(false);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  delete (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
});

/** The window as the app shows it on that system (or a browser: the preview). */
async function open(userAgent: string, inApp = true) {
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);
  if (inApp) (window as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
  const { AdminApp } = await import('../AdminApp');
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<AdminApp />));
}

const labels = () => [...container.querySelectorAll('button')].map((b) => b.getAttribute('aria-label'));
const button = (label: string) => container.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement;
const colour = (label: string) => getComputedStyle(button(label)).backgroundColor;

describe('The window buttons', () => {
  it('are drawn by the page on Windows only', async () => {
    await open(WINDOWS);
    expect(labels()).toEqual(['Minimize', 'Maximize', 'Close']);
  });

  it.each([
    ['macOS', MAC, true],
    ['Linux', LINUX, true],
    ['a browser on Windows', WINDOWS, false],
  ])('are left to the system on %s', async (_name, userAgent, inApp) => {
    await open(userAgent, inApp);
    expect(labels()).toEqual([]);
  });

  it('minimise, maximise and close the window', async () => {
    await open(WINDOWS);
    await act(async () => button('Minimize').click());
    expect(win.minimize).toHaveBeenCalledOnce();
    await act(async () => button('Maximize').click());
    expect(win.toggleMaximize).toHaveBeenCalledOnce();
    await act(async () => button('Close').click());
    expect(win.close).toHaveBeenCalledOnce();
  });

  it('follow a window maximised in another way', async () => {
    await open(WINDOWS);
    win.isMaximized.mockResolvedValue(true);
    await act(async () => window.dispatchEvent(new Event('resize')));
    expect(labels()).toEqual(['Minimize', 'Restore', 'Close']);
  });

  it('are not lit any more when a click took the window away', async () => {
    await open(WINDOWS);
    const plain = colour('Close');
    const move = () => button('Close').dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
    await act(async () => void move());
    expect(colour('Close')).not.toBe(plain);
    await act(async () => button('Close').click());
    expect(colour('Close')).toBe(plain);
    await act(async () => void move());
    expect(colour('Close')).not.toBe(plain);
  });
});
