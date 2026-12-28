import Box from '@mui/material/Box';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { isScreenSliding } from '../screenTransition';

// The slide between the pages inside a plugin's screen (the synths' tabs): the new page comes up
// from below over the one before, which stays in its place and dims. The old page stays mounted
// until it is covered. Not a view transition as between the screens: while one runs, Safari sends
// every tap to the body, and the tabs are often tapped one after the other.

const SLIDE_MS = 300;
const EASING = 'cubic-bezier(0.32, 0.72, 0, 1)';
/** Frames a page gets to measure itself and draw before it slides in. */
const DRAW_FRAMES = 3;

/** Slides `el` up into its place, then calls `onArrived`. Returns what stops it. */
function slideUp(el: HTMLElement, onArrived: () => void): () => void {
  const slide = el.animate([{ transform: 'translateY(100%)' }, { transform: 'none' }], {
    duration: SLIDE_MS,
    easing: EASING,
  });
  slide.pause();
  slide.onfinish = onArrived;
  let frames = 0;
  let request = window.requestAnimationFrame(function wait() {
    frames += 1;
    if (frames < DRAW_FRAMES) request = window.requestAnimationFrame(wait);
    else slide.play();
  });
  return () => {
    window.cancelAnimationFrame(request);
    slide.cancel();
  };
}

const canSlide = (el: HTMLElement) =>
  typeof el.animate === 'function' &&
  !isScreenSliding() &&
  !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function Layer({
  first,
  over,
  covered,
  onArrived,
  children,
}: {
  /** The page the screen opened with: just there. */
  first: boolean;
  /** Still has another page under it. */
  over: boolean;
  /** Another page is coming over this one. */
  covered: boolean;
  onArrived: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const arrive = useRef(onArrived);
  // One justified effect: runs the slide (Web Animations, external system) once, before the page
  // is painted. Where nothing slides the page is there at once.
  useLayoutEffect(() => {
    const el = ref.current;
    if (first || !el) return;
    if (canSlide(el)) return slideUp(el, () => arrive.current());
    arrive.current();
  }, [first]);
  return (
    <Box
      ref={ref}
      inert={covered}
      sx={{
        position: 'absolute',
        inset: 0,
        isolation: 'isolate',
        display: 'flex',
        flexDirection: 'column',
        borderRadius: 1,
      }}
      style={
        // The window colour: a page may be shorter than the one under it.
        over ? { backgroundColor: '#606f77', boxShadow: '0 0 24px rgba(0, 0, 0, 0.45)' } : undefined
      }
    >
      <Box
        // Only what is on the page dims, so a page under it never shows through.
        sx={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          transition: `opacity ${SLIDE_MS}ms ${EASING}`,
        }}
        style={{ opacity: covered ? 0.4 : 1 }}
      >
        {children}
      </Box>
    </Box>
  );
}

/**
 * The pages inside a plugin's screen, in a box that fills the column: when `page` changes, the new
 * one slides up over the one before. `children` draws the page it is given (for a moment two are
 * there at once).
 */
export function PageSlide<T extends string>({
  page,
  children,
}: {
  page: T;
  children: (page: T) => ReactNode;
}) {
  // From the bottom up: the last one is `page`, the ones under it are being covered.
  const [layers, setLayers] = useState([{ id: 0, page }]);
  const top = layers[layers.length - 1];
  if (top.page !== page) setLayers([...layers, { id: top.id + 1, page }]);
  return (
    <Box
      sx={{ position: 'relative', flex: 1, minHeight: 0, borderRadius: 1 }}
      // A page comes up from the box's own edge, never over the bottom of the screen: Safari
      // (iOS 26) takes the colour of what passes there for its toolbar, and keeps it.
      style={{ overflow: layers.length > 1 ? 'clip' : undefined }}
    >
      {layers.map((layer, i) => (
        <Layer
          key={layer.id}
          first={layer.id === 0}
          over={i > 0}
          covered={layer !== top}
          onArrived={() => setLayers((now) => now.filter((l) => l.id >= layer.id))}
        >
          {children(layer.page)}
        </Layer>
      ))}
    </Box>
  );
}
