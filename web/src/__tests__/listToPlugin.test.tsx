// @vitest-environment jsdom
//
// Between the plugin list and a plugin, in the whole app (Demo Mode): the preset name on a synth's
// card opens the synth in its preset browser, Open still opens the editor, and the list keeps its
// scroll position.

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { useRemoteStore } from '../core/store/remoteStore';
import { demoInstances } from '../products/registry';

const BACK_TO_EDITOR = 'button[aria-label="Back to the editor"]';

let container: HTMLDivElement;
let root: Root;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  // jsdom has no layout: the browser draws once it knows its size (a phone's here). It has neither
  // scrollIntoView nor a 2D canvas either.
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(readonly changed: (entries: object[]) => void) {}
      observe(target: Element) {
        this.changed([{ target, contentRect: target.getBoundingClientRect() }]);
      }
      disconnect() {}
    },
  );
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 390, 700));
  Element.prototype.scrollIntoView = () => {};
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
  act(() => root.render(<App />));
});

beforeEach(() => {
  act(() => useRemoteStore.getState().leaveInstance());
  act(() => useRemoteStore.getState().enterDemoMode(demoInstances));
});

afterAll(() => {
  act(() => useRemoteStore.getState().exitDemoMode());
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const buttons = (text: string) =>
  [...container.querySelectorAll('button')].filter((b) => b.textContent === text);

describe.each([
  ['synth80', 'Sync Lead'],
  ['synth81z', 'Tine Piano'],
])('%s', (pluginType, preset) => {
  it('starts in the preset browser from the preset name, and ‹ leads to the editor', () => {
    act(() => buttons(preset)[0].click());
    expect(useRemoteStore.getState().activeInstance?.pluginType).toBe(pluginType);
    const back = container.querySelector<HTMLButtonElement>(BACK_TO_EDITOR);
    expect(back).not.toBeNull();
    act(() => back?.click());
    expect(container.querySelector(BACK_TO_EDITOR)).toBeNull();
    expect(container.textContent).toContain(preset);
  });

  it('starts in the editor from Open, also after the browser was opened directly', () => {
    act(() => buttons(preset)[0].click());
    act(() => useRemoteStore.getState().leaveInstance());
    const index = useRemoteStore.getState().instances.findIndex((i) => i.pluginType === pluginType);
    act(() => buttons('Open')[index].click());
    expect(useRemoteStore.getState().activeInstance?.pluginType).toBe(pluginType);
    expect(container.querySelector(BACK_TO_EDITOR)).toBeNull();
  });
});

it('the list is where it was after a plugin was open, and at the top in a new Demo Mode', () => {
  const list = () =>
    [...container.querySelectorAll('.screen *')].find(
      (e) => getComputedStyle(e).overflowY === 'auto',
    ) as Element;
  expect(list().scrollTop).toBe(0);
  act(() => {
    list().scrollTop = 240;
    list().dispatchEvent(new Event('scroll'));
  });
  const before = list();
  act(() => buttons('Open')[7].click());
  act(() => buttons('← Back')[0].click());
  expect(list()).not.toBe(before);
  expect(list().scrollTop).toBe(240);

  act(() => useRemoteStore.getState().exitDemoMode());
  act(() => useRemoteStore.getState().enterDemoMode(demoInstances));
  expect(list().scrollTop).toBe(0);
});
