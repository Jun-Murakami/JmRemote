// The Synth-80 panel's building blocks, as its plugin window draws them (Synth-80 webui
// components Section / ParamFader / ParamKnob / Knob / WaveSelector / WaveformIcon /
// ModeToggleButton, at the window's full-size scale). Fingers instead of a mouse:
//  - a fader moves from its cap (a finger-sized grip around it); touching the rail elsewhere
//    scrolls the panel, so a pass over the panel never changes a value (a mouse may still click
//    the rail to jump there);
//  - a knob turns with a vertical drag that starts on it;
//  - a double tap on a cap or a knob returns it to the plugin's default.
// The value under a fader or knob is the plugin's own readout (displayText).
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { alpha, darken, lighten } from '@mui/material/styles';
import { createContext, memo, type ReactNode, useContext, useRef } from 'react';
import type { ParamControl } from '../../../core';
import { monoFontFamily } from '../../../design';
import { type ParamRef, splitReadout, useParamRef } from './model';

// ---- colours and context ----------------------------------------------------------------------

/** Section strips and controls: Upper tone, Lower tone, the patch row (the plugin's cyan). */
export const UPPER_STRIP = '#d0d8dd';
export const LOWER_STRIP = '#b8c2c7';
export const PATCH_STRIP = '#4fc3f7';
const STRIP_TEXT = '#192229';
const TEXT = '#e0e0e0';
const TEXT_SOFT = '#a0a0a0';
const PAPER = '#252525';

export interface PanelStyle {
  /** The strip colour, also the controls' accent (as the plugin's tone themes). */
  accent: string;
  /** The plugin is gone: controls are shown but do nothing. */
  locked: boolean;
}

export const PanelStyleContext = createContext<PanelStyle>({ accent: UPPER_STRIP, locked: false });
const usePanelStyle = () => useContext(PanelStyleContext);

/** Label room above every control, so rails and selectors start at the same height in a row. */
export const LABEL_H = 26;
const LABEL_FONT = 10;
const DOUBLE_TAP_MS = 320;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : Number.isFinite(v) ? v : 0);

function useDoubleTap(onDouble: () => void): () => void {
  const last = useRef(0);
  return () => {
    const now = performance.now();
    if (now - last.current < DOUBLE_TAP_MS) {
      last.current = 0;
      onDouble();
    } else {
      last.current = now;
    }
  };
}

/** Keeps the pointer on the control while dragging (refused when the pointer is already gone). */
function capture(e: React.PointerEvent<Element>) {
  try {
    e.currentTarget.setPointerCapture(e.pointerId);
  } catch {
    // The drag still follows the pointer while it stays over the control.
  }
}

/** Back to the plugin's default (one gesture). */
function resetToDefault(control: ParamControl) {
  const p = control.param;
  if (p) control.commit(p.defaultNorm);
}

// ---- Section ------------------------------------------------------------------------------------

export function Section({
  title,
  children,
  strip,
  joinLeft = false,
  dim = false,
  sx,
}: {
  title: string;
  children: ReactNode;
  /** Strip colour; defaults to the panel's accent. */
  strip?: string;
  /** Shares its left border with the section before it (VCO-1 → VCO-2, ENV-1 → ENV-2). */
  joinLeft?: boolean;
  /** Has no effect with the current settings (the plugin greys it out). */
  dim?: boolean;
  sx?: object;
}) {
  const { accent } = usePanelStyle();
  return (
    <Box
      sx={{
        position: 'relative',
        border: '1px solid rgba(255,255,255,0.1)',
        ...(joinLeft && { borderLeftWidth: 0 }),
        px: 0.75,
        pt: 2.75,
        pb: 0.6,
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        minHeight: 0,
        // No minWidth 0: as the plugin's grid (1fr = minmax(auto, 1fr)), a section is never
        // narrower than what it holds; the other columns give way instead.
        opacity: dim ? 0.4 : 1,
        transition: 'opacity 150ms ease',
        ...sx,
      }}
    >
      <Box
        sx={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          height: 16,
          pt: '2px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bgcolor: strip ?? accent,
          color: STRIP_TEXT,
          fontSize: 9.5,
          fontWeight: 700,
          letterSpacing: '0.1em',
          textTransform: 'uppercase',
          lineHeight: 1,
          whiteSpace: 'nowrap',
        }}
      >
        {title}
      </Box>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'stretch',
          justifyContent: 'center',
          gap: 0.4,
          flex: 1,
          minHeight: 0,
        }}
      >
        {children}
      </Box>
    </Box>
  );
}

/** A control's label: two lines' room, upper case, centred (the plugin's ParamHintLabel). */
export const ControlLabel = memo(function ControlLabel({
  children,
  height = LABEL_H,
}: {
  children: ReactNode;
  height?: number;
}) {
  return (
    <Box
      sx={{
        fontSize: LABEL_FONT,
        color: TEXT,
        textTransform: 'uppercase',
        letterSpacing: '0.06em',
        textAlign: 'center',
        lineHeight: 1.1,
        minHeight: height,
        mb: 0.5,
        whiteSpace: 'pre',
      }}
    >
      {children}
    </Box>
  );
});

function Readout({ text, minHeight = 23 }: { text: string | undefined; minHeight?: number }) {
  const { value, unit } = splitReadout(text);
  return (
    <Box
      sx={{
        fontSize: 9,
        color: TEXT,
        fontFamily: monoFontFamily,
        textAlign: 'center',
        lineHeight: 1.1,
        minHeight,
        whiteSpace: 'nowrap',
      }}
    >
      <Box component="span" sx={{ display: 'block' }}>
        {value || '\u00a0'}
      </Box>
      {unit && (
        <Box component="span" sx={{ display: 'block' }}>
          {unit}
        </Box>
      )}
    </Box>
  );
}

/** The small SYNC / KNOB switch under a label (the plugin's ModeToggleButton). */
export function ModeToggle({
  label,
  active,
  onToggle,
  top,
}: {
  label: string;
  active: boolean;
  onToggle: () => void;
  top: number;
}) {
  const { accent, locked } = usePanelStyle();
  return (
    <ButtonBase
      onClick={onToggle}
      disabled={locked}
      aria-pressed={active}
      sx={{
        position: 'absolute',
        top,
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 3,
        height: 14,
        px: 0.75,
        borderRadius: '3px',
        fontSize: 8,
        fontFamily: monoFontFamily,
        letterSpacing: '0.08em',
        lineHeight: 1,
        whiteSpace: 'nowrap',
        color: active ? accent : 'rgba(230,238,242,0.55)',
        border: `1px solid ${active ? accent : 'rgba(230,238,242,0.28)'}`,
        bgcolor: active ? alpha(accent, 0.18) : 'rgba(37,37,37,0.85)',
        boxShadow: active ? `0 0 4px ${alpha(accent, 0.45)}` : 'none',
        // A finger-sized target around the small switch.
        '&::after': { content: '""', position: 'absolute', inset: '-8px -6px' },
      }}
    >
      {label}
    </ButtonBase>
  );
}

/** Where a ModeToggle sits: just under a label of `lines` lines. */
export const modeToggleTop = (lines: number) => LABEL_FONT * 1.1 * lines + 2;

// ---- Fader --------------------------------------------------------------------------------------

type ScaleSide = 'none' | 'left' | 'right' | 'both';
const MARKS = Array.from({ length: 11 }, (_, i) => ({
  pos: i / 10,
  label: i === 0 ? '10' : i === 5 ? '5' : i === 10 ? '0' : undefined,
}));
const RAIL_HALF = 3;
const SCALE_GAP = 2;
const TICK_MAJOR = 5.5;
const TICK_MINOR = 5;
const THUMB_W = 15;
const THUMB_H = 26;
const THUMB_GRAD = 'linear-gradient(180deg, #5e5e5e 0%, #494949 45%, #3a3a3a 70%, #2e2e2e 100%)';

/** The ticks and numerals beside a rail (memoized: they never change while the fader moves). */
const FaderScale = memo(function FaderScale({ side }: { side: ScaleSide }) {
  const showLeft = side === 'both' || side === 'left';
  const showRight = side === 'both' || side === 'right';
  return (
    <Box aria-hidden sx={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
      {MARKS.map((m) => {
        const major = m.label !== undefined;
        const top = `${m.pos * 100}%`;
        const tick = {
          position: 'absolute',
          top,
          width: major ? TICK_MAJOR : TICK_MINOR,
          height: '1px',
          bgcolor: major ? 'rgba(230,238,242,0.78)' : 'rgba(230,238,242,0.5)',
          transform: 'translateY(-50%)',
        } as const;
        const text = {
          position: 'absolute',
          top,
          width: 12,
          color: 'rgba(230,238,242,0.92)',
          fontFamily: monoFontFamily,
          fontSize: 7,
          lineHeight: 1,
          transform: 'translateY(-50%)',
        } as const;
        const off = RAIL_HALF + SCALE_GAP;
        return (
          <Box component="span" key={m.pos}>
            <Box component="span" sx={{ ...tick, right: `calc(50% + ${off}px)` }} />
            <Box component="span" sx={{ ...tick, left: `calc(50% + ${off}px)` }} />
            {major && showLeft && (
              <Box
                component="span"
                sx={{ ...text, right: `calc(50% + ${off + TICK_MAJOR}px)`, textAlign: 'right' }}
              >
                {m.label}
              </Box>
            )}
            {major && showRight && (
              <Box
                component="span"
                sx={{ ...text, left: `calc(50% + ${off + TICK_MAJOR}px)`, textAlign: 'left' }}
              >
                {m.label}
              </Box>
            )}
          </Box>
        );
      })}
    </Box>
  );
});

export function Fader({
  control: controlProp,
  p: ref,
  label,
  scale = 'both',
  bipolar = false,
  steps,
  readout,
  width = 31,
}: {
  /** The parameter, resolved here (the usual way: only this control re-renders). */
  p?: ParamRef;
  /** A ready control instead (compound controls that combine parameters). */
  control?: ParamControl;
  label: string;
  scale?: ScaleSide;
  /** Fills from the centre (the plugin's bipolar parameters). */
  bipolar?: boolean;
  /** Snaps to this many positions (an enum shown as a fader, e.g. LFO sync divisions). */
  steps?: number;
  /** Replaces the plugin's readout. */
  readout?: string;
  width?: number;
}) {
  const own = useParamRef(controlProp ? undefined : ref);
  const control = controlProp ?? own;
  const { accent, locked } = usePanelStyle();
  const railRef = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ y0: number; v0: number; h: number; moved: boolean } | null>(null);
  const doubleTap = useDoubleTap(() => resetToDefault(control));
  const p = control.param;
  const value = p?.value ?? 0;
  const disabled = locked || p === undefined;

  const quantize = (v: number) =>
    steps && steps > 1 ? Math.round(clamp01(v) * (steps - 1)) / (steps - 1) : clamp01(v);

  const start = (e: React.PointerEvent<HTMLElement>, v0: number) => {
    const rail = railRef.current;
    if (!rail || disabled) return;
    e.stopPropagation();
    capture(e);
    // On-screen height: the pointer moves in screen px, also when the panel is scaled to fit.
    drag.current = {
      y0: e.clientY,
      v0,
      h: Math.max(1, rail.getBoundingClientRect().height),
      moved: false,
    };
    control.begin();
  };
  const move = (e: React.PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    const dy = e.clientY - d.y0;
    if (!d.moved && Math.abs(dy) < 2) return;
    d.moved = true;
    control.set(quantize(d.v0 - dy / d.h));
  };
  const end = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    control.end();
    if (!d.moved) doubleTap();
  };
  // A mouse may click anywhere on the rail (the cap jumps there and follows); a finger may not.
  const railDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || disabled || !railRef.current) return;
    const r = railRef.current.getBoundingClientRect();
    const v = quantize(1 - (e.clientY - r.top) / Math.max(1, r.height));
    start(e, v);
    control.set(v);
    if (drag.current) drag.current.moved = true;
  };

  const atCenter = bipolar && Math.abs(value - 0.5) < 0.0001;
  const fillTop = bipolar ? (value > 0.5 ? 1 - value : 0.5) : 1 - value;
  const fillH = bipolar ? Math.abs(value - 0.5) : value;
  const fillGrad = `linear-gradient(180deg, ${lighten(accent, 0.2)} 0%, ${accent} 50%, ${darken(accent, 0.2)} 100%)`;

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        width,
        flexShrink: 0,
        height: '100%',
        minHeight: 0,
        userSelect: 'none',
        opacity: p === undefined ? 0.4 : 1,
      }}
    >
      <ControlLabel>{label}</ControlLabel>
      <Box
        ref={railRef}
        onPointerDown={railDown}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        sx={{ position: 'relative', flex: 1, minHeight: 0, width: '100%' }}
      >
        <FaderScale side={scale} />
        <Box
          sx={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: '50%',
            width: 6,
            transform: 'translateX(-50%)',
            borderRadius: '2px',
            bgcolor: '#1a1a1a',
            border: '1px solid #404040',
            boxSizing: 'border-box',
          }}
        />
        {fillH > 0.0001 && !atCenter && (
          <Box
            sx={{
              position: 'absolute',
              left: '50%',
              width: 6,
              transform: 'translateX(-50%)',
              borderRadius: '2px',
              background: fillGrad,
              pointerEvents: 'none',
            }}
            // Inline: a changing sx value would add a CSS rule on every frame of a drag.
            style={{ top: `${fillTop * 100}%`, height: `${fillH * 100}%` }}
          />
        )}
        {bipolar && (
          <Box
            sx={{
              position: 'absolute',
              top: '50%',
              right: 'calc(50% + 11px)',
              transform: 'translateY(-50%)',
              width: 0,
              height: 0,
              borderTop: '4px solid transparent',
              borderBottom: '4px solid transparent',
              borderLeft: `5px solid ${atCenter ? accent : 'rgba(255,255,255,0.18)'}`,
              pointerEvents: 'none',
            }}
          />
        )}
        {/* The cap, with a finger-sized grip around it. */}
        <Box
          role="slider"
          aria-label={label.replace('\n', ' ')}
          aria-valuemin={0}
          aria-valuemax={1}
          aria-valuenow={value}
          aria-valuetext={readout ?? p?.displayText}
          onPointerDown={(e) => start(e, value)}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
          style={{ top: `${(1 - value) * 100}%` }}
          sx={{
            position: 'absolute',
            left: '50%',
            width: 40,
            height: 44,
            transform: 'translate(-50%, -50%)',
            touchAction: 'none',
            cursor: disabled ? 'default' : 'ns-resize',
            zIndex: 2,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Box
            sx={{
              position: 'relative',
              width: THUMB_W,
              height: THUMB_H,
              borderRadius: '3px',
              background: THUMB_GRAD,
              border: '1px solid rgba(0,0,0,0.55)',
              boxShadow:
                '0 2px 4px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.22), inset 0 -2px 3px rgba(0,0,0,0.42)',
              '&::before': {
                content: '""',
                position: 'absolute',
                left: 1,
                right: 1,
                top: '50%',
                height: 2,
                transform: 'translateY(-50%)',
                bgcolor: accent,
                boxShadow: `0 0 3px ${accent}`,
              },
            }}
          />
        </Box>
      </Box>
      <Box sx={{ mt: 2 }}>
        <Readout text={readout ?? p?.displayText} />
      </Box>
    </Box>
  );
}

// ---- Knob ---------------------------------------------------------------------------------------

/** The readout mirrored inside the parameter's range (min + max - value), same decimals. */
function invertedReadout(p: ParamControl['param']): string | undefined {
  const text = p?.displayText;
  if (!p || text === undefined || p.minReal === undefined || p.maxReal === undefined) return text;
  const { value, unit } = splitReadout(text);
  const n = Number.parseFloat(value);
  if (!Number.isFinite(n)) return text;
  const decimals = value.includes('.') ? value.length - value.indexOf('.') - 1 : 0;
  const mirrored = (p.minReal + p.maxReal - n).toFixed(decimals);
  return unit ? `${mirrored} ${unit}` : mirrored;
}

const KNOB_START = 240;
const KNOB_SWEEP = 240;
const PX_PER_FULL_RANGE = 200;

function polar(cx: number, cy: number, r: number, clockDeg: number) {
  const a = ((clockDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
}

function arcPath(cx: number, cy: number, r: number, startClock: number, sweep: number) {
  const s = polar(cx, cy, r, startClock);
  const e = polar(cx, cy, r, startClock + sweep);
  return `M ${s.x.toFixed(2)} ${s.y.toFixed(2)} A ${r} ${r} 0 ${sweep > 180 ? 1 : 0} 1 ${e.x.toFixed(2)} ${e.y.toFixed(2)}`;
}

/** The plugin's Knob: a 240° track and the value arc (from the top when bipolar). */
export function KnobArc({
  value,
  size,
  color,
  bipolar = false,
  thickness = 5,
}: {
  value: number;
  size: number;
  color: string;
  bipolar?: boolean;
  thickness?: number;
}) {
  const v = clamp01(value);
  const r = (size - thickness) / 2 - 1;
  const c = size / 2;
  const center = KNOB_START + KNOB_SWEEP / 2;
  const atCenter = bipolar && Math.abs(v - 0.5) < 0.0001;
  let valueD: string | null = null;
  if (bipolar) {
    if (!atCenter) {
      const sweep = (KNOB_SWEEP / 2) * Math.abs(v - 0.5) * 2;
      valueD = v > 0.5 ? arcPath(c, c, r, center, sweep) : arcPath(c, c, r, center - sweep, sweep);
    }
  } else if (v > 0.001) {
    valueD = arcPath(c, c, r, KNOB_START, KNOB_SWEEP * v);
  }
  const mw = Math.max(4, Math.round(size * 0.12));
  const mh = Math.max(3, Math.round(size * 0.09));
  const tip = c - r - thickness / 2 - 3;
  return (
    <svg width={size} height={size} style={{ display: 'block', overflow: 'visible' }} aria-hidden>
      <path
        d={arcPath(c, c, r, KNOB_START, KNOB_SWEEP)}
        stroke="rgba(255,255,255,0.10)"
        strokeWidth={thickness}
        fill="none"
        strokeLinecap="round"
      />
      {valueD && <path d={valueD} stroke={color} strokeWidth={thickness} fill="none" />}
      {bipolar && (
        <polygon
          points={`${c - mw / 2},${tip - mh} ${c + mw / 2},${tip - mh} ${c},${tip}`}
          fill={atCenter ? color : 'rgba(255,255,255,0.18)'}
        />
      )}
    </svg>
  );
}

export function Knob({
  control: controlProp,
  p: ref,
  label,
  size = 36,
  bipolar = false,
  steps,
  readout,
  labelHeight = LABEL_H,
  invert = false,
}: {
  /** The parameter, resolved here (the usual way: only this control re-renders). */
  p?: ParamRef;
  /** A ready control instead (compound controls that combine parameters). */
  control?: ParamControl;
  label: string;
  size?: number;
  bipolar?: boolean;
  steps?: number;
  readout?: string;
  labelHeight?: number;
  /** Turns the other way (the plugin's invertNormalized, e.g. BALANCE with Upper on the left). */
  invert?: boolean;
}) {
  const own = useParamRef(controlProp ? undefined : ref);
  const control = controlProp ?? own;
  const { accent, locked } = usePanelStyle();
  const drag = useRef<{ y0: number; v0: number; moved: boolean } | null>(null);
  const doubleTap = useDoubleTap(() => resetToDefault(control));
  const p = control.param;
  const value = invert ? 1 - (p?.value ?? 0) : (p?.value ?? 0);
  const text = readout ?? (invert ? invertedReadout(p) : p?.displayText);
  const disabled = locked || p === undefined;
  const quantize = (v: number) =>
    steps && steps > 1 ? Math.round(clamp01(v) * (steps - 1)) / (steps - 1) : clamp01(v);

  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.stopPropagation();
    capture(e);
    drag.current = { y0: e.clientY, v0: value, moved: false };
    control.begin();
  };
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const dy = e.clientY - d.y0;
    if (!d.moved && Math.abs(dy) < 3) return;
    d.moved = true;
    const v = quantize(d.v0 - dy / PX_PER_FULL_RANGE);
    control.set(invert ? 1 - v : v);
  };
  const up = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    control.end();
    if (!d.moved) doubleTap();
  };

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        mx: '4px',
        height: '100%',
        minHeight: 0,
        userSelect: 'none',
        opacity: p === undefined ? 0.4 : 1,
      }}
    >
      <ControlLabel height={labelHeight}>{label}</ControlLabel>
      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Box
          role="slider"
          aria-label={label.replace('\n', ' ')}
          aria-valuemin={0}
          aria-valuemax={1}
          aria-valuenow={value}
          aria-valuetext={text}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          sx={{
            touchAction: 'none',
            cursor: disabled ? 'default' : 'ns-resize',
            // A finger-sized target around small knobs.
            p: size < 36 ? `${Math.round((36 - size) / 2)}px` : 0,
            m: size < 36 ? `-${Math.round((36 - size) / 2)}px` : 0,
          }}
        >
          <KnobArc value={value} size={size} color={accent} bipolar={bipolar} />
        </Box>
        <Box
          sx={{
            mt: `-${Math.max(0, Math.round(size * 0.225 - 5))}px`,
            position: 'relative',
            zIndex: 1,
          }}
        >
          <Readout text={text} minHeight={20} />
        </Box>
      </Box>
    </Box>
  );
}

// ---- Selector -----------------------------------------------------------------------------------

type WaveName =
  | 'Triangle'
  | 'Sawtooth'
  | 'Saw Up'
  | 'Saw Down'
  | 'Pulse'
  | 'Square'
  | 'Noise'
  | 'Random'
  | 'Env Normal'
  | 'Env Inverted';

const WAVE_POINTS: Record<WaveName, string> = {
  Triangle: '0,5 3,2 6,5 9,8 12,5 15,2 18,5 21,8 24,5',
  Sawtooth: '0,8 6,2 6,8 12,2 12,8 18,2 18,8 24,2',
  'Saw Up': '0,8 6,2 6,8 12,2 12,8 18,2 18,8 24,2',
  'Saw Down': '0,2 6,8 6,2 12,8 12,2 18,8 18,2 24,8',
  Pulse: '0,8 3,8 3,2 6,2 6,8 15,8 15,2 18,2 18,8 24,8',
  Square: '0,8 0,2 6,2 6,8 12,8 12,2 18,2 18,8 24,8',
  Noise: '0,5 2,2 4,8 6,3 8,9 10,2 12,7 14,3 16,8 18,2 20,9 22,4 24,7',
  Random: '0,7 4,7 4,3 8,3 8,9 12,9 12,5 16,5 16,2 20,2 20,8 24,8',
  'Env Normal': '0,8 3,2 7,5 17,5 24,8',
  'Env Inverted': '0,2 3,8 7,5 17,5 24,2',
};

/** The plugin's waveform pictograms (VCO / LFO waves, envelope polarity). */
export function WaveIcon({ wave }: { wave: string }) {
  const points = WAVE_POINTS[wave as WaveName];
  if (!points) return null;
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 10"
      width={24}
      height={10}
      style={{ display: 'block', overflow: 'visible' }}
    >
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** NRM / INV drawn as envelope shapes (the plugin's renderPolarityOption). */
export function polarityOption(opt: string): ReactNode {
  if (opt === 'NRM') return <WaveIcon wave="Env Normal" />;
  if (opt === 'INV') return <WaveIcon wave="Env Inverted" />;
  return opt;
}

export const waveOption = (opt: string): ReactNode => <WaveIcon wave={opt} />;

export function Selector({
  control: controlProp,
  p: ref,
  label,
  options,
  rows,
  valueOrder,
  render,
  hideLabel = false,
  solid = false,
  itemHeight,
  rowFloor = 14,
  centerVertically = false,
}: {
  /** The parameter, resolved here (the usual way: only this control re-renders). */
  p?: ParamRef;
  /** A ready control instead (compound controls that combine parameters). */
  control?: ParamControl;
  label?: string;
  options: readonly string[];
  /** Lays the buttons out for this many rows of the column's height (the tone rows). */
  rows?: number;
  /** The parameter value of each listed option, when the list is not in value order. */
  valueOrder?: readonly number[];
  render?: (opt: string, index: number) => ReactNode;
  hideLabel?: boolean;
  /** Opaque buttons (the SYNC switch laid over the VCO divider). */
  solid?: boolean;
  itemHeight?: number;
  rowFloor?: number;
  centerVertically?: boolean;
}) {
  const own = useParamRef(controlProp ? undefined : ref);
  const control = controlProp ?? own;
  const { accent, locked } = usePanelStyle();
  const p = control.param;
  const n = options.length;
  const current = n > 1 ? Math.round(clamp01(p?.value ?? 0) * (n - 1)) : 0;
  const shown = valueOrder ? Math.max(0, valueOrder.indexOf(current)) : current;
  const disabled = locked || p === undefined;
  const pick = (row: number) => {
    const v = valueOrder ? (valueOrder[row] ?? row) : row;
    control.commit(n > 1 ? v / (n - 1) : 0);
  };
  const rowsMode = rows !== undefined;
  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        mx: '4px',
        width: 40,
        flexShrink: 0,
        height: centerVertically ? 'auto' : '100%',
        alignSelf: centerVertically ? 'stretch' : undefined,
        minHeight: 0,
        opacity: p === undefined ? 0.4 : 1,
      }}
    >
      {!hideLabel && <ControlLabel>{label ?? ''}</ControlLabel>}
      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: '100%',
        }}
      >
        <Box
          role="radiogroup"
          aria-label={(label ?? '').replace('\n', ' ')}
          sx={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            ...(rowsMode && { height: '100%' }),
          }}
        >
          {options.map((opt, i) => {
            const selected = i === shown;
            return (
              <ButtonBase
                key={opt}
                role="radio"
                aria-checked={selected}
                aria-label={opt}
                disabled={disabled}
                onClick={() => pick(i)}
                sx={{
                  minWidth: 24,
                  ...(rowsMode
                    ? { flex: '0 0 auto', height: `max(${rowFloor}px, calc(100% / ${rows}))` }
                    : { minHeight: itemHeight ?? 17 }),
                  px: '6px',
                  py: '2px',
                  lineHeight: 1,
                  fontSize: 11,
                  fontFamily: 'inherit',
                  color: selected ? darken(accent, 0.6) : TEXT_SOFT,
                  fontWeight: selected ? 600 : 400,
                  border: '1px solid rgba(255,255,255,0.12)',
                  mt: i === 0 ? 0 : '-1px',
                  borderRadius: i === 0 ? '4px 4px 0 0' : i === n - 1 ? '0 0 4px 4px' : 0,
                  bgcolor: selected ? lighten(accent, 0.1) : solid ? PAPER : 'transparent',
                  whiteSpace: 'nowrap',
                  letterSpacing: '0.02em',
                  '&.Mui-disabled': { color: selected ? darken(accent, 0.6) : TEXT_SOFT },
                }}
              >
                {render ? render(opt, i) : opt}
              </ButtonBase>
            );
          })}
        </Box>
      </Box>
      {rowsMode && <Box sx={{ height: 16, flexShrink: 0 }} aria-hidden />}
    </Box>
  );
}
