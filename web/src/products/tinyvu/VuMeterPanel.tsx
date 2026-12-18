import Paper from '@mui/material/Paper';
import { useLayoutEffect, useRef, useState } from 'react';
import { VU_BASE_HEIGHT, VU_BASE_WIDTH, VuDial, type VuThemeName } from './VuDial';

const ASPECT = VU_BASE_WIDTH / VU_BASE_HEIGHT;

export interface MeterFit {
  /** Size of one dial. */
  width: number;
  height: number;
  /** Space between the L and R dials. */
  gap: number;
}

/**
 * Each dial keeps the plugin's 200:110 aspect and is as large as the area allows. Stereo dials are
 * always side by side, also on a portrait phone (the plugin window stacks them when that shows
 * them larger; on the phone the user asked for L | R in every orientation). Mono uses the whole
 * area.
 */
export function fitMeters(w: number, h: number, mono: boolean): MeterFit {
  if (w <= 0 || h <= 0) return { width: 0, height: 0, gap: 0 };
  const gap = mono ? 0 : Math.max(2, Math.min(12, Math.round(w * 0.03)));
  const slotW = mono ? w : Math.max(0, (w - gap) / 2);
  let mw = slotW;
  let mh = mw / ASPECT;
  if (mh > h) {
    mh = h;
    mw = mh * ASPECT;
  }
  return { width: Math.floor(mw), height: Math.floor(mh), gap };
}

export interface VuMeterPanelProps {
  mono: boolean;
  referenceDb: number;
  theme: VuThemeName;
  /** Indices of rmsDbL / rmsDbR in the meter frames. */
  leftIndex: number | undefined;
  rightIndex: number | undefined;
}

// The plugin's meter panel padding (Paper py 1.5 / px 2).
const PANEL_PAD_X = 16;
const PANEL_PAD_Y = 12;

/**
 * Top offset of the panel inside its area so that it sits in the vertical middle of the screen
 * (`viewportHeight`), as far as the area allows: when the screen is too low (a phone on its side)
 * it stays inside the area, right below whatever is above it.
 */
export function centredPanelTop(
  areaTop: number,
  areaHeight: number,
  panelHeight: number,
  viewportHeight: number,
): number {
  const wanted = viewportHeight / 2 - panelHeight / 2 - areaTop;
  return Math.max(0, Math.min(Math.max(0, areaHeight - panelHeight), wanted));
}

/**
 * The plugin's meter panel with one dial (mono) or L and R dials, as large as the area allows.
 * The panel wraps the dials (on a portrait phone they are width-bound, and a panel stretched to the
 * full height would only add empty space) and sits in the vertical middle of the screen.
 */
export function VuMeterPanel({
  mono,
  referenceDb,
  theme,
  leftIndex,
  rightIndex,
}: VuMeterPanelProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [area, setArea] = useState({ w: 0, h: 0, top: 0, viewportH: 0 });

  // One justified effect: the dials follow the size and place of their area and the screen height
  // (ResizeObserver and window resize, both external).
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const r = el.getBoundingClientRect();
      setArea({
        w: Math.floor(r.width),
        h: Math.floor(r.height),
        top: r.top,
        viewportH: window.innerHeight,
      });
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  }, []);

  const fit = fitMeters(
    Math.max(0, area.w - 2 * PANEL_PAD_X),
    Math.max(0, area.h - 2 * PANEL_PAD_Y),
    mono,
  );
  const visible = fit.width > 0 && fit.height > 0;
  const panelHeight = fit.height + 2 * PANEL_PAD_Y;
  const top = centredPanelTop(area.top, area.h, panelHeight, area.viewportH);
  return (
    <div
      ref={ref}
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      {visible && (
        <Paper
          elevation={2}
          sx={{
            mt: `${top}px`,
            display: 'flex',
            gap: `${fit.gap}px`,
            px: `${PANEL_PAD_X}px`,
            py: `${PANEL_PAD_Y}px`,
          }}
        >
          <VuDial
            levelIndex={leftIndex}
            referenceDb={referenceDb}
            width={fit.width}
            height={fit.height}
            theme={theme}
            channelLabel={mono ? undefined : 'L'}
          />
          {!mono && (
            <VuDial
              levelIndex={rightIndex}
              referenceDb={referenceDb}
              width={fit.width}
              height={fit.height}
              theme={theme}
              channelLabel="R"
            />
          )}
        </Paper>
      )}
    </div>
  );
}
