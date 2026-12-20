import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import { type ReactNode, useEffect, useState, useSyncExternalStore } from 'react';
import { ControlScreen, useActiveInstance } from '../../core';
import { EffectChain } from './EffectChain';
import { LCD_INK, lcdPanelSx, metalFaceplateSx, prepareBrushedNoise } from './lcd';
import { findType } from './meta';
import {
  ChainBypass,
  isOn,
  LCD_DIVIDER,
  type MasterRange,
  MasterVolume,
  PatchVolume,
  useFxRack,
} from './rack';
import { SlotEditor } from './SlotEditor';

// Synth-80 FX on the phone, in the plugin's look: the brushed-metal faceplate with the LCD set into
// it. On the LCD: the effect chain's master bypass, the chain (folding onto two rows when narrow),
// the selected slot's knobs on a grid, and the patch volume. On the metal beside or under the LCD:
// the master volume with the output meter.

const WIDE = 600;

function useWidth(): [(el: HTMLElement | null) => void, number] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);
  // One justified effect: observes the element's width (external system).
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      setWidth(Math.floor(entries[0]?.contentRect.width ?? 0));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, width];
}

/**
 * The chain as 3 + 2: a screen in portrait (phone or tablet), or a phone in landscape (its height
 * is below a tablet's; the same bound as the preset browser's tablet layout). A tablet in
 * landscape keeps the five in one row.
 */
const CHAIN_THREE_A_ROW = '(orientation: portrait), (max-height: 559px)';
function subscribeChainThree(onChange: () => void): () => void {
  const mq = window.matchMedia(CHAIN_THREE_A_ROW);
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}
const isChainThree = () => window.matchMedia(CHAIN_THREE_A_ROW).matches;

/** A short screen (a phone in landscape): the chain's two rows sit closer, so the page fits. */
const CHAIN_DENSE = '(orientation: landscape) and (max-height: 559px)';
function subscribeChainDense(onChange: () => void): () => void {
  const mq = window.matchMedia(CHAIN_DENSE);
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}
const isChainDense = () => window.matchMedia(CHAIN_DENSE).matches;

function useSize(): [(el: HTMLElement | null) => void, { w: number; h: number }] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  // One justified effect: observes the element's size (external system).
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(() => {
      // The border box (the clip path is drawn in it), not the content rect.
      const r = el.getBoundingClientRect();
      const w = Math.round(r.width);
      const h = Math.round(r.height);
      setSize((cur) => (cur.w === w && cur.h === h ? cur : { w, h }));
    });
    ro.observe(el, { box: 'border-box' });
    return () => ro.disconnect();
  }, [el]);
  return [setEl, size];
}

// Portrait: the LCD keeps PATCH VOLUME in its bottom-left corner and is cut away at the bottom
// right, where the VOLUME fader and the meter sit on the metal (the plugin keeps them off the LCD).
const NOTCH_W = 128;
const NOTCH_FADER_H = 120;
/** Fader label, cap room, value box (WhiteFader) and the gap to the LCD above. */
const NOTCH_H = NOTCH_FADER_H + 68 + 12;
const LCD_RADIUS = 4;

/** The LCD's outline with the bottom-right notch, for clip-path (rounded like the panel). */
export function notchedPanelPath(
  w: number,
  h: number,
  notchW: number,
  notchH: number,
  r = LCD_RADIUS,
) {
  const nx = w - notchW;
  const ny = h - notchH;
  return [
    `M ${r} 0 H ${w - r} A ${r} ${r} 0 0 1 ${w} ${r}`,
    `V ${ny - r} A ${r} ${r} 0 0 1 ${w - r} ${ny}`,
    `H ${nx + r} A ${r} ${r} 0 0 0 ${nx} ${ny + r}`,
    `V ${h - r} A ${r} ${r} 0 0 1 ${nx - r} ${h}`,
    `H ${r} A ${r} ${r} 0 0 1 0 ${h - r} V ${r} A ${r} ${r} 0 0 1 ${r} 0 Z`,
  ].join(' ');
}

/** The panel's dark rim along the notch (the CSS border only follows the rectangle). */
function NotchRim({ w, h }: { w: number; h: number }) {
  const r = LCD_RADIUS;
  const nx = w - NOTCH_W;
  const ny = h - NOTCH_H;
  const d = [
    `M ${w - 0.5} ${ny - r - 2} V ${ny - r} A ${r - 0.5} ${r - 0.5} 0 0 1 ${w - r} ${ny - 0.5}`,
    `H ${nx + r} A ${r + 0.5} ${r + 0.5} 0 0 0 ${nx - 0.5} ${ny + r}`,
    `V ${h - r} A ${r - 0.5} ${r - 0.5} 0 0 1 ${nx - r} ${h - 0.5} H ${nx - r - 2}`,
  ].join(' ');
  return (
    <Box
      component="svg"
      aria-hidden="true"
      width={w}
      height={h}
      // The LCD gives its SVG a drop shadow; the rim is part of the panel, not a glyph on it.
      style={{ filter: 'none' }}
      sx={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}
    >
      <path d={d} fill="none" stroke="rgba(0,0,0,0.5)" strokeWidth={1} />
      <path
        d={`M ${w - r} ${ny - 1.5} H ${nx + r}`}
        stroke="rgba(255,255,255,0.08)"
        strokeWidth={1}
      />
    </Box>
  );
}

export function Synth80FxView() {
  return (
    <ControlScreen title="Synth-80 FX">
      <FxPanel />
    </ControlScreen>
  );
}

/**
 * The FX view's faceplate (LCD with the chain and the selected slot, PATCH VOLUME, VOLUME and the
 * meter), also the Synth-80 editor's EFFECT page. `chainExtra` goes at the right of the EFFECT
 * CHAIN row (the synth's EFFECT LOCK).
 */
export function FxPanel({
  chainExtra,
  masterRange,
}: {
  chainExtra?: ReactNode;
  /** VOLUME's dB range and marks (Synth81Z: -30 .. +12); Synth-80's by default. */
  masterRange?: MasterRange;
} = {}) {
  // One justified effect: the faceplate's noise bitmap is drawn once (a canvas, outside React).
  useEffect(prepareBrushedNoise, []);
  const { missing } = useActiveInstance();
  const { types, slots, chain, selected, setSelected, toggleBypass, selectType, move } =
    useFxRack();
  const sel = slots[selected];
  const [measure, width] = useWidth();
  const [lcdMeasure, lcdSize] = useSize();
  // Inside the LCD's padding and border (the grid of knobs is laid out in it).
  const lcdWidth = Math.max(0, lcdSize.w - 18);
  const wide = width >= WIDE;
  // The screen's orientation and size, not the panel's (the panel is only as tall as its content).
  const chainThree = useSyncExternalStore(subscribeChainThree, isChainThree, () => false);
  const chainDense = useSyncExternalStore(subscribeChainDense, isChainDense, () => false);
  const notched = !wide && lcdSize.w > NOTCH_W * 2 && lcdSize.h > NOTCH_H + 40;

  // The edit page shares the LCD with the patch volume column when wide.
  const editorWidth = wide ? Math.max(0, lcdWidth - 120) : lcdWidth;

  return (
    <Paper
      ref={measure}
      elevation={0}
      sx={{
        // As tall as its content, at the top: the metal shows the same margin above and below
        // the LCD (no empty black below it). It still scrolls when taller than the screen.
        flex: '0 1 auto',
        minHeight: 0,
        overflowY: 'auto',
        borderRadius: 1,
        p: 1.5,
        display: 'flex',
        flexDirection: wide ? 'row' : 'column',
        // Landscape: the LCD is as tall as the VOLUME column beside it (as in the plugin window).
        alignItems: 'stretch',
        gap: 2,
        scrollbarWidth: 'none',
        '&::-webkit-scrollbar': { display: 'none' },
        ...metalFaceplateSx,
      }}
    >
      <Box
        sx={{
          position: 'relative',
          flex: wide ? 1 : '0 0 auto',
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <Box
          ref={lcdMeasure}
          sx={{
            position: 'relative',
            flex: wide ? 1 : '0 0 auto',
            minWidth: 0,
            p: 1,
            pb: wide ? 1 : 0,
            display: 'flex',
            flexDirection: 'column',
            gap: 1.25,
            ...lcdPanelSx,
            ...(notched && {
              clipPath: `path('${notchedPanelPath(lcdSize.w, lcdSize.h, NOTCH_W, NOTCH_H)}')`,
            }),
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <ChainBypass disabled={missing} />
            {chainExtra && <Box sx={{ ml: 'auto' }}>{chainExtra}</Box>}
          </Box>
          {types.length === 0 && (
            <Typography sx={{ fontSize: '0.8rem', color: LCD_INK }}>
              Waiting for the effect list from the plugin…
            </Typography>
          )}
          <EffectChain
            slots={chain}
            types={types}
            selected={selected}
            disabled={missing}
            onSelect={setSelected}
            onToggleBypass={toggleBypass}
            onSelectType={selectType}
            onMove={move}
            perRow={chainThree ? 3 : undefined}
            dense={chainDense}
          />
          <Box sx={{ height: '1px', bgcolor: LCD_DIVIDER, mx: -1 }} />
          <Box
            sx={{ display: 'flex', flexDirection: wide ? 'row' : 'column', gap: wide ? 1.5 : 0 }}
          >
            <Box sx={{ flex: 1, minWidth: 0, py: 0.5, pb: wide ? 0.5 : 1.25 }}>
              {sel && (
                <SlotEditor
                  slot={selected}
                  type={findType(types, chain[selected].typeId)}
                  bypassed={isOn(sel.bypass)}
                  params={sel.params}
                  width={editorWidth}
                  disabled={missing}
                />
              )}
            </Box>
            {wide ? (
              <Box
                sx={{
                  flexShrink: 0,
                  display: 'flex',
                  justifyContent: 'center',
                  width: 110,
                  borderLeft: `1px dashed ${LCD_DIVIDER}`,
                  pl: 1,
                }}
              >
                <PatchVolume disabled={missing} />
              </Box>
            ) : (
              // Portrait: PATCH VOLUME in the LCD's bottom-left corner; the rest of that row is
              // the notch with the VOLUME fader and the meter on the metal.
              <Box sx={{ display: 'flex', height: NOTCH_H }}>
                <Box
                  sx={{
                    flex: 1,
                    minWidth: 0,
                    ml: -1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    borderTop: `1px dashed ${LCD_DIVIDER}`,
                  }}
                >
                  <PatchVolume disabled={missing} size={60} />
                </Box>
                <Box sx={{ width: NOTCH_W - 8, flexShrink: 0 }} />
              </Box>
            )}
          </Box>
          {notched && <NotchRim w={lcdSize.w} h={lcdSize.h} />}
        </Box>
        {!wide && (
          <Box
            sx={{
              position: 'absolute',
              right: 0,
              bottom: 0,
              width: NOTCH_W,
              height: NOTCH_H,
              pt: '12px',
              pl: '12px',
              boxSizing: 'border-box',
              display: 'flex',
              justifyContent: 'center',
            }}
          >
            <MasterVolume disabled={missing} height={NOTCH_FADER_H} range={masterRange} />
          </Box>
        )}
      </Box>
      {wide && (
        <Box sx={{ flexShrink: 0 }}>
          <MasterVolume disabled={missing} height={170} range={masterRange} />
        </Box>
      )}
    </Paper>
  );
}
