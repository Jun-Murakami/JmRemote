// @vitest-environment jsdom
//
// The slide between the list and a plugin's screen: the screen always changes, with or without
// view transitions, and the attribute the motion hangs on goes away afterwards.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { switchScreen } from '../screenTransition';

const root = document.documentElement;
const flushPromises = () => vi.advanceTimersByTimeAsync(0);

/** Runs the update later, as browsers do (they picture the old screen first). */
function mockViewTransitions() {
  const runs: { run: () => void; finish: () => void }[] = [];
  document.startViewTransition = vi.fn((update: () => void) => {
    let finish = () => {};
    const finished = new Promise<void>((resolve) => {
      finish = resolve;
    });
    runs.push({ run: update, finish });
    return { ready: Promise.reject(new Error('skipped')), finished };
  }) as unknown as typeof document.startViewTransition;
  return runs;
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.runAllTimers();
  vi.useRealTimers();
  Reflect.deleteProperty(document, 'startViewTransition');
  Reflect.deleteProperty(window, 'matchMedia');
});

describe('switchScreen', () => {
  it('changes the screen at once without view transitions, then cleans up', () => {
    const update = vi.fn(() => expect(root.dataset.screen).toBe('forward'));
    switchScreen('forward', update);
    expect(update).toHaveBeenCalledTimes(1);
    vi.runAllTimers();
    expect(root.dataset.screen).toBeUndefined();
  });

  it('changes the screen inside the view transition; a skipped one raises nothing', async () => {
    const runs = mockViewTransitions();
    const update = vi.fn();
    switchScreen('back', update);
    expect(root.dataset.screen).toBe('back');
    expect(update).not.toHaveBeenCalled();
    runs[0].run();
    expect(update).toHaveBeenCalledTimes(1);
    runs[0].finish();
    await flushPromises();
    expect(root.dataset.screen).toBeUndefined();
  });

  it('a slide that ends late leaves the newer one alone', async () => {
    const runs = mockViewTransitions();
    switchScreen('forward', () => {});
    switchScreen('back', () => {});
    runs[0].finish();
    await flushPromises();
    expect(root.dataset.screen).toBe('back');
    runs[1].finish();
    await flushPromises();
    expect(root.dataset.screen).toBeUndefined();
  });

  it("opening waits for the plugin's values, but not for long", async () => {
    const slide = { effect: null as unknown, pause: vi.fn(), play: vi.fn() };
    class MockKeyframeEffect {
      pseudoElement = '::view-transition-new(screen)';
    }
    vi.stubGlobal('KeyframeEffect', MockKeyframeEffect);
    slide.effect = new MockKeyframeEffect();
    document.getAnimations = () => [slide as unknown as Animation];
    document.startViewTransition = ((update: () => void) => {
      update();
      return { ready: Promise.resolve(), finished: Promise.resolve() };
    }) as unknown as typeof document.startViewTransition;

    let filled = false;
    switchScreen(
      'forward',
      () => {},
      () => filled,
    );
    await vi.advanceTimersByTimeAsync(100);
    expect(slide.pause).toHaveBeenCalledTimes(1);
    expect(slide.play).not.toHaveBeenCalled();
    filled = true;
    await vi.advanceTimersByTimeAsync(20);
    expect(slide.play).toHaveBeenCalledTimes(1);

    filled = false;
    switchScreen(
      'forward',
      () => {},
      () => filled,
    );
    await vi.advanceTimersByTimeAsync(300);
    expect(slide.play).toHaveBeenCalledTimes(2);

    switchScreen('back', () => {});
    await vi.advanceTimersByTimeAsync(300);
    expect(slide.pause).toHaveBeenCalledTimes(2);
    Reflect.deleteProperty(document, 'getAnimations');
    vi.unstubAllGlobals();
  });

  it('does not move anything with "reduce motion" on', () => {
    mockViewTransitions();
    window.matchMedia = vi.fn(() => ({ matches: true })) as unknown as typeof window.matchMedia;
    const update = vi.fn(() => expect(root.dataset.screen).toBeUndefined());
    switchScreen('forward', update);
    expect(update).toHaveBeenCalledTimes(1);
    expect(document.startViewTransition).not.toHaveBeenCalled();
  });
});
