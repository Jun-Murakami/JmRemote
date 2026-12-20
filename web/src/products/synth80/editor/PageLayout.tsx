// A page of the editor: a few of the plugin's sections, laid out for the screen at hand and drawn
// larger. Each page gives an arrangement for portrait and one for landscape (rows of sections with
// their share of the width and their smallest width, in the plugin's px). The arrangement is laid
// out on a canvas in the plugin's px and scaled up to the screen (at most `maxScale`), so the
// sections keep the plugin's look while their controls become finger-sized; the canvas then fills
// the screen (rails grow taller, sections wider), and nothing scrolls.
import Box from '@mui/material/Box';
import { type ReactNode, useEffect, useState } from 'react';
import { useActiveInstance, useParam } from '../../../core';
import { metalFaceplateSx, prepareBrushedNoise } from '../../synth80fx/lcd';
import { GLOBAL, type ToneSlot } from '../params';
import { KEY_MODE_WHOLE, keyModeIndex, ToneSlotContext } from './model';
import { LOWER_STRIP, PATCH_STRIP, PanelStyleContext, UPPER_STRIP } from './panel';

export interface PageItem {
  key: string;
  node: ReactNode;
  /** Share of the row's width. */
  fr: number;
  /** Smallest width (plugin px) its controls need. */
  minW: number;
}

export interface PageArrangement {
  rows: { items: PageItem[]; grow?: number }[];
  /** Smallest height of a row (plugin px): below it the page scales down instead. */
  minRowH: number;
}

const GAP = 6;
const PAD = 10;
/** The space between a page's sections (plugin px). */
export const PAGE_GAP = GAP;

/**
 * A landscape page box at least this tall (screen px) is a tablet's: pages that give a `tablet`
 * arrangement use it there (more rows, larger controls), and keep `landscape` for a phone.
 */
export const TABLET_PAGE_MIN_H = 480;

export interface PageArrangements {
  portrait: PageArrangement;
  landscape: PageArrangement;
  /** Tablet in landscape; defaults to `landscape`. */
  tablet?: PageArrangement;
}

/** The arrangement for a w × h page box. */
export function arrangementFor(w: number, h: number, a: PageArrangements): PageArrangement {
  if (w < h) return a.portrait;
  return a.tablet && h >= TABLET_PAGE_MIN_H ? a.tablet : a.landscape;
}

/** The scale that fits `arrangement` into a w × h box (plugin px → screen px). */
export function pageScale(
  arrangement: PageArrangement,
  w: number,
  h: number,
  maxScale: number,
): number {
  if (w <= 0 || h <= 0) return 1;
  const designW =
    Math.max(
      ...arrangement.rows.map(
        (r) => r.items.reduce((n, it) => n + it.minW, 0) + GAP * (r.items.length - 1),
      ),
    ) +
    PAD * 2;
  // Rows share the height by `grow`: a row of grow 1 must still get minRowH.
  const rows = arrangement.rows.length;
  const grow = arrangement.rows.reduce((n, r) => n + (r.grow ?? 1), 0);
  const designH = grow * arrangement.minRowH + GAP * (rows - 1) + PAD * 2;
  return Math.min(maxScale, w / designW, h / designH);
}

function useBoxSize(): [(el: HTMLElement | null) => void, { w: number; h: number }] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  // One justified effect: observes the element's size (external system).
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (!r) return;
      const w = Math.floor(r.width);
      const h = Math.floor(r.height);
      setSize((cur) => (cur.w === w && cur.h === h ? cur : { w, h }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, size];
}

/** The tone a page edits, its colours, and the dimming of Lower in Whole (as Full mode). */
export function ToneScope({ slot, children }: { slot: ToneSlot; children: ReactNode }) {
  const { missing } = useActiveInstance();
  const lowerSilent = keyModeIndex(useParam(GLOBAL.KEY_MODE).param?.value) === KEY_MODE_WHOLE;
  return (
    <ToneSlotContext.Provider value={slot}>
      <PanelStyleContext.Provider
        value={{ accent: slot === 'lower' ? LOWER_STRIP : UPPER_STRIP, locked: missing }}
      >
        <Box
          sx={{
            flex: 1,
            minHeight: 0,
            display: 'flex',
            opacity: slot === 'lower' && lowerSilent ? 0.4 : 1,
            transition: 'opacity 200ms ease',
          }}
        >
          {children}
        </Box>
      </PanelStyleContext.Provider>
    </ToneSlotContext.Provider>
  );
}

/**
 * The GLOBAL page's scope: the patch row's colours (the plugin's cyan) and the tone being edited
 * for the per-section parameters; it never dims (as Full mode's patch row).
 */
export function PatchScope({ slot, children }: { slot: ToneSlot; children: ReactNode }) {
  const { missing } = useActiveInstance();
  return (
    <ToneSlotContext.Provider value={slot}>
      <PanelStyleContext.Provider value={{ accent: PATCH_STRIP, locked: missing }}>
        <Box sx={{ flex: 1, minHeight: 0, display: 'flex' }}>{children}</Box>
      </PanelStyleContext.Provider>
    </ToneSlotContext.Provider>
  );
}

export function PageLayout({
  portrait,
  landscape,
  tablet,
  maxScale = 2,
}: PageArrangements & {
  maxScale?: number;
}) {
  // One justified effect: the faceplate's noise bitmap is drawn once (a canvas, outside React).
  useEffect(prepareBrushedNoise, []);
  const [measure, size] = useBoxSize();
  const arrangement = arrangementFor(size.w, size.h, { portrait, landscape, tablet });
  const k = pageScale(arrangement, size.w, size.h, maxScale);
  return (
    <Box
      ref={measure}
      sx={{
        flex: 1,
        minHeight: 0,
        minWidth: 0,
        position: 'relative',
        overflow: 'hidden',
        borderRadius: 1,
        bgcolor: '#0b0b0b',
      }}
    >
      {size.w > 0 && (
        <Box
          sx={{
            position: 'absolute',
            left: 0,
            top: 0,
            transformOrigin: '0 0',
            boxSizing: 'border-box',
            display: 'flex',
            flexDirection: 'column',
            color: '#e0e0e0',
            ...metalFaceplateSx,
          }}
          // The canvas in plugin px: the screen's size divided by the scale.
          style={{
            width: size.w / k,
            height: size.h / k,
            transform: `scale(${k})`,
            padding: PAD,
            gap: GAP,
          }}
        >
          {arrangement.rows.map((row) => (
            <div
              key={row.items.map((it) => it.key).join('+')}
              style={{
                flex: row.grow ?? 1,
                minHeight: 0,
                display: 'grid',
                gridTemplateColumns: row.items
                  .map((it) => `minmax(${it.minW}px, ${it.fr}fr)`)
                  .join(' '),
                gap: GAP,
              }}
            >
              {row.items.map((it) => (
                <div key={it.key} style={{ minWidth: 0, height: '100%' }}>
                  {it.node}
                </div>
              ))}
            </div>
          ))}
        </Box>
      )}
    </Box>
  );
}
