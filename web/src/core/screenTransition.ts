// The slide between the plugin list and a plugin's screen, as on a phone: opening a plugin brings
// its screen in from the right over the list, going back takes it out to the right again.
//
// The browser's view transitions do it: they keep a picture of the old screen, so the store can
// drop the plugin's data at once while the picture still moves. Browsers without them (Safari
// before 18) only animate the new screen in. The motion itself is in index.css, under
// html[data-screen]. With "reduce motion" on, the screen just changes.

import { flushSync } from 'react-dom';

/** `forward`: list → plugin. `back`: plugin → list. */
export type ScreenDirection = 'forward' | 'back';

/** Longer than the entrance in index.css for browsers without view transitions. */
const ENTRANCE_MS = 400;

/** Frames a plugin's screen gets to measure itself and draw before it slides in. */
const DRAW_FRAMES = 3;
/** The slide starts after this long at the latest, whatever `isFilled` says. */
const MAX_HOLD_MS = 250;

let latest = 0;

/** Whether the screen itself is sliding: nothing in it should slide on its own then. */
export function isScreenSliding(): boolean {
  return document.documentElement.dataset.screen !== undefined;
}

/**
 * Keeps the slide at its start, with the new screen still out of sight, until that screen has
 * drawn: many plugin screens measure their panels first and fill them on the next frames.
 */
function holdUntilDrawn(isFilled: () => boolean): void {
  const slides = document
    .getAnimations()
    .filter(
      (a) =>
        a.effect instanceof KeyframeEffect &&
        a.effect.pseudoElement?.startsWith('::view-transition'),
    );
  for (const slide of slides) slide.pause();
  const start = performance.now();
  let frames = 0;
  const check = () => {
    frames += 1;
    const drawn = frames >= DRAW_FRAMES && isFilled();
    if (drawn || performance.now() - start >= MAX_HOLD_MS) {
      for (const slide of slides) slide.play();
    } else {
      window.requestAnimationFrame(check);
    }
  };
  window.requestAnimationFrame(check);
}

/**
 * Runs `update`, which changes the screen, with the slide. `isFilled` (forward only) tells
 * whether the plugin's values have arrived; the slide waits for them a moment.
 */
export function switchScreen(
  direction: ScreenDirection,
  update: () => void,
  isFilled: () => boolean = () => true,
): void {
  latest += 1;
  const mine = latest;
  const root = document.documentElement;
  const settle = () => {
    // A newer slide has taken over the attribute.
    if (mine === latest) delete root.dataset.screen;
  };

  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    settle();
    update();
    return;
  }

  root.dataset.screen = direction;
  if (typeof document.startViewTransition !== 'function') {
    update();
    window.setTimeout(settle, ENTRANCE_MS);
    return;
  }
  // flushSync: the new screen has to be in the page when this returns.
  const transition = document.startViewTransition(() => flushSync(update));
  // `ready` rejects when the slide is skipped (page hidden, or another one started): `update` ran
  // anyway.
  transition.ready.then(
    () => {
      if (direction === 'forward') holdUntilDrawn(isFilled);
    },
    () => {},
  );
  transition.finished.then(settle, settle);
}
