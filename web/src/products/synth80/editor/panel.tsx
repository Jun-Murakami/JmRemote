// The Synth-80 panel's building blocks, as its plugin window draws them (Synth-80 webui
// components Section / ParamFader / ParamKnob / Knob / WaveSelector / WaveformIcon /
// ModeToggleButton, at the window's full-size scale). Fingers instead of a mouse:
//  - a fader moves from its cap (a finger-sized grip around it); touching the rail elsewhere
//    scrolls the panel, so a pass over the panel never changes a value (a mouse may still click
//    the rail to jump there);
//  - a knob turns with a vertical drag that starts on it;
//  - a double tap on a cap or a knob returns it to the plugin's default;
//  - tapping the value above it, or holding the cap / knob, opens the value box (the plugin's
//    ValueInputPopper): the plugin reads the typed text as its readouts are written
//    (param.parseText), Synth-80 also takes the MKS-80 panel's 0-100.
// The value above a fader or knob is the plugin's own readout (displayText). The plugin draws it
// below the control; here it stands above, where a finger on the control does not cover it.
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { alpha, darken, lighten } from '@mui/material/styles';
import { type CSSProperties, createContext, memo, type ReactNode, useContext, useRef } from 'react';
import {
  openValueEntry,
  type ParamControl,
  parseEntryNumber,
  useLongPress,
  useRequestCommand,
  type ValueEntryMode,
} from '../../../core';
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
  /** Labels as written ("Pitch Depth", Synth81Z) instead of Synth-80's upper case. */
  mixedCaseLabels?: boolean;
}

export const PanelStyleContext = createContext<PanelStyle>({ accent: UPPER_STRIP, locked: false });
/**
 * Corner radius of toggle groups (selectors, LCD segments, On/Off). The plugins draw these with
 * MUI's ToggleButtonGroup, whose buttons take the theme's shape.borderRadius (8px in Synth-80 and
 * Synth81Z) on the group's outer corners only.
 */
export const TOGGLE_RADIUS = 8;

export const usePanelStyle = () => useContext(PanelStyleContext);

/** Label room above every control, so rails and selectors start at the same height in a row. */
export const LABEL_H = 26;
const LABEL_FONT = 10;
const DOUBLE_TAP_MS = 320;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : Number.isFinite(v) ? v : 0);

export function useDoubleTap(onDouble: () => void): () => void {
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

// ---- value box ----------------------------------------------------------------------------------

/**
 * What the value box offers. Synth-80 (panelValues) also takes the MKS-80 panel's 0-100 (the
 * plugin's default entry mode), Synth81Z only the readout's own units.
 */
export const ValueEntryOptionsContext = createContext<{ panelValues: boolean }>({
  panelValues: false,
});

const ENTRY_MODE_KEY = 'jmremote.synth80.valueEntryMode';

function storedEntryMode(): string {
  try {
    return localStorage.getItem(ENTRY_MODE_KEY) === 'raw' ? 'raw' : 'panel';
  } catch {
    return 'panel';
  }
}

function storeEntryMode(id: string) {
  try {
    localStorage.setItem(ENTRY_MODE_KEY, id);
  } catch {
    // Not remembered (private browsing): the box starts in 0-100 next time.
  }
}

/** A readout's value that is a plain non-negative number (digits and a point on the keyboard). */
const isPlainNumber = (v: string) => /^\d*\.?\d+$/.test(v);

export const COULD_NOT_READ = (text: string) => `Could not read "${text}".`;
export const NO_ANSWER = 'No answer from the plugin. Try again.';

/**
 * Opens the value box for a parameter control: the readout's units, read by the plugin
 * (param.parseText), and with panelValues the 0-100 of the MKS-80 panel. The value is then set
 * like a tap (control.commit), so a linked control (Whole mode) moves both tones.
 */
export function useParamEntry(
  control: ParamControl,
  label: string,
  opts: { invert?: boolean; signed?: boolean; readout?: string; hint?: string },
): (anchor?: Element | null) => void {
  const { panelValues } = useContext(ValueEntryOptionsContext);
  const requestCommand = useRequestCommand();
  const latest = useRef({ control, opts });
  latest.current = { control, opts };
  return (anchor) => {
    const { control: c, opts: o } = latest.current;
    const p = c.param;
    if (!p) return;
    const shown = o.readout ?? (o.invert ? invertedReadout(p) : p.displayText);
    const { value: shownValue, unit } = splitReadout(shown);
    const displayNorm = o.invert ? 1 - p.value : p.value;
    const raw: ValueEntryMode = {
      id: 'raw',
      label: unit || 'Value',
      initialText: shownValue,
      hint: o.hint ?? (unit ? `In ${unit}` : 'As shown above the control'),
      keyboard: o.signed || !isPlainNumber(shownValue) ? 'text' : 'decimal',
    };
    const modes: ValueEntryMode[] = panelValues
      ? [
          {
            id: 'panel',
            label: '0-100',
            initialText: String(Math.round(displayNorm * 100)),
            hint: '0-100, as on the MKS-80 panel',
            keyboard: 'numeric',
          },
          raw,
        ]
      : [raw];
    openValueEntry({
      anchor,
      title: label.replace('\n', ' '),
      modes,
      mode: panelValues ? storedEntryMode() : 'raw',
      onModeChange: storeEntryMode,
      commit: async (text, mode) => {
        const { control: cc, opts: oo } = latest.current;
        const cp = cc.param;
        if (!cp) return 'This control is not available now.';
        if (mode === 'panel') {
          const n = /^\d+$/.test(text) ? Number(text) : Number.NaN;
          if (!(n >= 0 && n <= 100)) return 'Enter a whole number from 0 to 100.';
          cc.commit(oo.invert ? 1 - n / 100 : n / 100);
          return null;
        }
        let typed = text;
        if (oo.invert) {
          // The readout is mirrored inside the range: back to the plugin's own value.
          const n = parseEntryNumber(text);
          if (n === null || cp.minReal === undefined || cp.maxReal === undefined) {
            return COULD_NOT_READ(text);
          }
          typed = String(cp.minReal + cp.maxReal - n);
        }
        const r = await requestCommand({
          command: 'param.parseText',
          args: { paramId: cp.id, text: typed },
        });
        const value = r.data?.value;
        if (r.ok && typeof value === 'number' && Number.isFinite(value)) {
          cc.commit(clamp01(value));
          return null;
        }
        return r.error === 'DISCONNECTED' || r.error === 'TIMEOUT'
          ? NO_ANSWER
          : COULD_NOT_READ(text);
      },
    });
  };
}

// ---- Section ------------------------------------------------------------------------------------

export function Section({
  title,
  children,
  strip,
  joinLeft = false,
  dim = false,
  spread = false,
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
  /** Spreads the controls over the width (a page's sections are wider than the plugin's). */
  spread?: boolean;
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
          justifyContent: spread ? 'space-evenly' : 'center',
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
  const { mixedCaseLabels } = usePanelStyle();
  return (
    <Box
      sx={{
        fontSize: mixedCaseLabels ? 11 : LABEL_FONT,
        color: TEXT,
        textTransform: mixedCaseLabels ? 'none' : 'uppercase',
        letterSpacing: mixedCaseLabels ? 0 : '0.06em',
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

/** The readout's text box: wide enough for any value ("-49.9", "11648", "32'C#", "1/16."). */
const READOUT_W = 56;

/** Its height: a value line and a unit line. */
const READOUT_H = 20;

/**
 * The value above a fader or knob, at the bottom of its box (a value without a unit stands right
 * over its control). A new value arrives many times a second while a control moves, so its text
 * sits in a box that is isolated from the rest of the page: a fixed size, absolutely placed (it
 * never sizes the control) and fully contained (`contain: strict`), so the browser lays out and
 * repaints that box only. It is centred on the control and may be wider than it.
 */
function Readout({
  text,
  onTap,
  label,
}: {
  text: string | undefined;
  /** Tapping the value opens the value box. */
  onTap?: (anchor: HTMLElement) => void;
  label?: string;
}) {
  const { value, unit } = splitReadout(text);
  const box: CSSProperties = {
    position: 'relative',
    width: '100%',
    height: READOUT_H,
    flexShrink: 0,
  };
  const content = (
    <span
      style={{
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'flex-end',
        position: 'absolute',
        left: '50%',
        top: 0,
        width: READOUT_W,
        height: READOUT_H,
        marginLeft: -READOUT_W / 2,
        contain: 'strict',
        fontSize: 9,
        color: TEXT,
        fontFamily: monoFontFamily,
        lineHeight: 1.1,
        textAlign: 'center',
        whiteSpace: 'nowrap',
      }}
    >
      <span>{value || '\u00a0'}</span>
      {unit && <span>{unit}</span>}
    </span>
  );
  if (!onTap) return <div style={box}>{content}</div>;
  return (
    <button
      type="button"
      aria-label={label ? `${label.replace('\n', ' ')} value` : undefined}
      onClick={(e) => onTap(e.currentTarget)}
      style={{
        ...box,
        display: 'block',
        padding: 0,
        margin: 0,
        border: 'none',
        background: 'none',
        font: 'inherit',
        color: 'inherit',
        cursor: 'pointer',
        touchAction: 'manipulation',
      }}
    >
      {content}
    </button>
  );
}

/** A column without a value (a selector, a switch) beside faders: it leaves the room of their values
 *  empty, so its buttons stand at the height of the rails. */
export function ReadoutRoom() {
  return <Box sx={{ height: 16, flexShrink: 0 }} aria-hidden />;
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
      disableRipple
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
        // A finger-sized target around the small switch (not below it: the value is there).
        '&::after': { content: '""', position: 'absolute', inset: '-14px -6px 0' },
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

/**
 * The ticks and numerals beside a rail (10 / 5 / 0), drawn as one SVG: the page has dozens of
 * faders, and 37 positioned elements each made every layout of the page slower. Memoized: they
 * never change while the fader moves. Heights are percentages of the rail; x is in px (`width` is
 * the fader column's). The numerals stand outside the SVG's box (overflow visible).
 */
const FaderScale = memo(function FaderScale({ side, width }: { side: ScaleSide; width: number }) {
  const showLeft = side === 'both' || side === 'left';
  const showRight = side === 'both' || side === 'right';
  const c = width / 2;
  const off = RAIL_HALF + SCALE_GAP;
  return (
    <svg
      aria-hidden="true"
      width={width}
      height="100%"
      style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }}
    >
      {MARKS.map((m) => {
        const major = m.label !== undefined;
        const len = major ? TICK_MAJOR : TICK_MINOR;
        const y = `${m.pos * 100}%`;
        const stroke = major ? 'rgba(230,238,242,0.78)' : 'rgba(230,238,242,0.5)';
        return (
          <g key={m.pos}>
            <line x1={c - off - len} x2={c - off} y1={y} y2={y} stroke={stroke} strokeWidth={1} />
            <line x1={c + off} x2={c + off + len} y1={y} y2={y} stroke={stroke} strokeWidth={1} />
            {major && showLeft && (
              <text x={c - off - TICK_MAJOR} y={y} textAnchor="end" style={SCALE_TEXT}>
                {m.label}
              </text>
            )}
            {major && showRight && (
              <text x={c + off + TICK_MAJOR} y={y} textAnchor="start" style={SCALE_TEXT}>
                {m.label}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
});

const SCALE_TEXT = {
  fill: 'rgba(230,238,242,0.92)',
  fontFamily: monoFontFamily,
  fontSize: 7,
  dominantBaseline: 'central',
} as const;

/**
 * A drag's values, applied at most once per screen frame (touch can report moves faster than the
 * screen redraws; each applied value re-renders the control). end() applies the last one first.
 */
function useFrameSetter(control: ParamControl) {
  const ctl = useRef(control);
  ctl.current = control;
  const pending = useRef<number | null>(null);
  const raf = useRef(0);
  const apply = () => {
    raf.current = 0;
    const v = pending.current;
    pending.current = null;
    if (v !== null) ctl.current.set(v);
  };
  return {
    set: (v: number) => {
      pending.current = v;
      if (!raf.current) raf.current = requestAnimationFrame(apply);
    },
    flush: () => {
      if (raf.current) cancelAnimationFrame(raf.current);
      apply();
    },
  };
}

// The fader and knob are drawn with plain elements and fixed style objects: they re-render on
// every frame of a drag, and MUI's sx is processed again on each render.
const FADER_ROOT: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  flexShrink: 0,
  height: '100%',
  minHeight: 0,
  userSelect: 'none',
};
const RAIL: CSSProperties = {
  position: 'relative',
  flex: 1,
  minHeight: 0,
  width: '100%',
  // The cap stands half its height beyond the rail at both ends: room for it under the readout,
  // and below the rail (a little less there: the section's own padding follows).
  marginTop: THUMB_H / 2,
  marginBottom: THUMB_H / 2 - 2,
};
const RAIL_LINE: CSSProperties = {
  position: 'absolute',
  top: 0,
  bottom: 0,
  left: '50%',
  width: 6,
  marginLeft: -3,
  borderRadius: 2,
  background: '#1a1a1a',
  border: '1px solid #404040',
};
const FILL: CSSProperties = {
  position: 'absolute',
  top: 0,
  bottom: 0,
  left: '50%',
  width: 6,
  marginLeft: -3,
  borderRadius: 2,
  pointerEvents: 'none',
  // translateY's % is of the bar's own height (the rail's): moving it needs no layout.
  transformOrigin: '50% 0',
};
const MARKER: CSSProperties = {
  position: 'absolute',
  top: '50%',
  right: 'calc(50% + 11px)',
  marginTop: -4,
  width: 0,
  height: 0,
  borderTop: '4px solid transparent',
  borderBottom: '4px solid transparent',
  pointerEvents: 'none',
};
/**
 * A rail-high track moved with a transform (no layout); it lets touches through to the panel. It
 * rests right above the rail and comes down over it, with the cap at its bottom edge: a track that
 * reached below the rail would count as content to scroll to (a box around the fader then scrolls).
 */
const CAP_TRACK: CSSProperties = {
  position: 'absolute',
  top: '-100%',
  bottom: '100%',
  left: '50%',
  width: 40,
  marginLeft: -20,
  pointerEvents: 'none',
  zIndex: 2,
};
/** The finger-sized grip around the cap, at the track's bottom edge. */
const CAP_GRIP: CSSProperties = {
  position: 'absolute',
  left: 0,
  bottom: -22,
  width: 40,
  height: 44,
  pointerEvents: 'auto',
  touchAction: 'none',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
};
const CAP: CSSProperties = {
  position: 'relative',
  width: THUMB_W,
  height: THUMB_H,
  borderRadius: 3,
  background: THUMB_GRAD,
  border: '1px solid rgba(0,0,0,0.55)',
  boxShadow:
    '0 2px 4px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.22), inset 0 -2px 3px rgba(0,0,0,0.42)',
};
const CAP_LINE: CSSProperties = {
  position: 'absolute',
  left: 1,
  right: 1,
  top: '50%',
  height: 2,
  marginTop: -1,
};

export function Fader({
  control: controlProp,
  p: ref,
  label,
  scale = 'both',
  bipolar = false,
  steps,
  readout,
  width = 31,
  hideLabel = false,
}: {
  /** The parameter, resolved here (the usual way: only this control re-renders). */
  p?: ParamRef;
  /** A ready control instead (compound controls that combine parameters). */
  control?: ParamControl;
  label: string;
  /** No label above the rail (a row with column headings, e.g. Synth81Z's operator rows). */
  hideLabel?: boolean;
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
  const frame = useFrameSetter(control);
  const railRef = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{
    y0: number;
    v0: number;
    h: number;
    moved: boolean;
    el: HTMLElement;
  } | null>(null);
  const doubleTap = useDoubleTap(() => resetToDefault(control));
  const p = control.param;
  const value = p?.value ?? 0;
  const disabled = locked || p === undefined;
  const openEntry = useParamEntry(control, label, { signed: bipolar, readout });
  // Holding the cap: the gesture ends (nothing moved) and the value box opens.
  const longPress = useLongPress(() => {
    const d = drag.current;
    if (!d || d.moved) return;
    drag.current = null;
    frame.flush();
    control.end();
    openEntry(d.el);
  });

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
      el: e.currentTarget,
    };
    control.begin();
    longPress.start();
  };
  const move = (e: React.PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    const dy = e.clientY - d.y0;
    if (!d.moved && Math.abs(dy) < 2) return;
    if (!d.moved) longPress.cancel();
    d.moved = true;
    frame.set(quantize(d.v0 - dy / d.h));
  };
  const end = () => {
    if (longPress.consumeFired()) return;
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    frame.flush();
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
    <div style={{ ...FADER_ROOT, width, opacity: p === undefined ? 0.4 : 1 }}>
      {!hideLabel && <ControlLabel>{label}</ControlLabel>}
      <Readout
        text={readout ?? p?.displayText}
        label={label}
        onTap={disabled ? undefined : openEntry}
      />
      <div
        ref={railRef}
        onPointerDown={railDown}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        style={RAIL}
      >
        <FaderScale side={scale} width={width} />
        <div style={RAIL_LINE} />
        {fillH > 0.0001 && !atCenter && (
          <div
            style={{
              ...FILL,
              background: fillGrad,
              transform: `translateY(${fillTop * 100}%) scaleY(${fillH})`,
            }}
          />
        )}
        {bipolar && (
          <div
            style={{
              ...MARKER,
              borderLeft: `5px solid ${atCenter ? accent : 'rgba(255,255,255,0.18)'}`,
            }}
          />
        )}
        <div style={{ ...CAP_TRACK, transform: `translateY(${(1 - value) * 100}%)` }}>
          <div
            role="slider"
            tabIndex={-1}
            aria-label={label.replace('\n', ' ')}
            aria-valuemin={0}
            aria-valuemax={1}
            aria-valuenow={value}
            aria-valuetext={readout ?? p?.displayText}
            onPointerDown={(e) => start(e, value)}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
            style={{ ...CAP_GRIP, cursor: disabled ? 'default' : 'ns-resize' }}
          >
            <div style={CAP}>
              <div style={{ ...CAP_LINE, background: accent, boxShadow: `0 0 3px ${accent}` }} />
            </div>
          </div>
        </div>
      </div>
    </div>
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

const KNOB_ROOT: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  margin: '0 4px',
  height: '100%',
  minHeight: 0,
  userSelect: 'none',
};
/** Between a knob and the value above it: room for a bipolar knob's ▼ (every knob: a row lines up). */
const KNOB_VALUE_GAP = 6;
const KNOB_BODY: CSSProperties = {
  flex: 1,
  minHeight: 0,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
};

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
  const frame = useFrameSetter(control);
  const drag = useRef<{ y0: number; v0: number; moved: boolean; el: HTMLElement } | null>(null);
  const doubleTap = useDoubleTap(() => resetToDefault(control));
  const p = control.param;
  const value = invert ? 1 - (p?.value ?? 0) : (p?.value ?? 0);
  const text = readout ?? (invert ? invertedReadout(p) : p?.displayText);
  const disabled = locked || p === undefined;
  const quantize = (v: number) =>
    steps && steps > 1 ? Math.round(clamp01(v) * (steps - 1)) / (steps - 1) : clamp01(v);
  const openEntry = useParamEntry(control, label, { invert, signed: bipolar, readout });
  // Holding the knob: the gesture ends (nothing moved) and the value box opens.
  const longPress = useLongPress(() => {
    const d = drag.current;
    if (!d || d.moved) return;
    drag.current = null;
    frame.flush();
    control.end();
    openEntry(d.el);
  });

  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.stopPropagation();
    capture(e);
    drag.current = { y0: e.clientY, v0: value, moved: false, el: e.currentTarget };
    control.begin();
    longPress.start();
  };
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const dy = e.clientY - d.y0;
    if (!d.moved && Math.abs(dy) < 3) return;
    if (!d.moved) longPress.cancel();
    d.moved = true;
    const v = quantize(d.v0 - dy / PX_PER_FULL_RANGE);
    frame.set(invert ? 1 - v : v);
  };
  const up = () => {
    if (longPress.consumeFired()) return;
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    frame.flush();
    control.end();
    if (!d.moved) doubleTap();
  };

  // A finger-sized target around small knobs.
  const pad = size < 36 ? Math.round((36 - size) / 2) : 0;
  return (
    <div style={{ ...KNOB_ROOT, opacity: p === undefined ? 0.4 : 1 }}>
      <ControlLabel height={labelHeight}>{label}</ControlLabel>
      <div style={KNOB_BODY}>
        <Readout text={text} label={label} onTap={disabled ? undefined : openEntry} />
        <div
          role="slider"
          tabIndex={-1}
          aria-label={label.replace('\n', ' ')}
          aria-valuemin={0}
          aria-valuemax={1}
          aria-valuenow={value}
          aria-valuetext={text}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          style={{
            touchAction: 'none',
            cursor: disabled ? 'default' : 'ns-resize',
            padding: pad,
            // The arc is open at the bottom: that part of its box is empty, so it takes no room.
            margin: `${KNOB_VALUE_GAP - pad}px ${-pad}px ${-pad - Math.round(size * 0.225)}px`,
          }}
        >
          <KnobArc value={value} size={size} color={accent} bipolar={bipolar} />
        </div>
      </div>
    </div>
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
  stacked = false,
  width = 40,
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
  /** One of several in a column: the buttons follow their label, the room is left below them. */
  stacked?: boolean;
  /** The column's width (wider options, e.g. Synth81Z's "Full Time"). */
  width?: number;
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
        width,
        flexShrink: 0,
        height: centerVertically ? 'auto' : '100%',
        alignSelf: centerVertically ? 'stretch' : undefined,
        minHeight: 0,
        opacity: p === undefined ? 0.4 : 1,
      }}
    >
      {!hideLabel && <ControlLabel>{label ?? ''}</ControlLabel>}
      {rowsMode && !stacked && <ReadoutRoom />}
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
                disableRipple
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
                  borderRadius: verticalGroupRadius(i, n),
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
      {rowsMode && stacked && <ReadoutRoom />}
    </Box>
  );
}

/** Rounds only the outer corners of button i in a vertical group of n (as MUI's group does). */
export function verticalGroupRadius(i: number, n: number): string | number {
  const r = `${TOGGLE_RADIUS}px`;
  if (n <= 1) return r;
  if (i === 0) return `${r} ${r} 0 0`;
  if (i === n - 1) return `0 0 ${r} ${r}`;
  return 0;
}

/** Rounds only the outer corners of button i in a horizontal group of n. */
export function horizontalGroupRadius(i: number, n: number): string | number {
  const r = `${TOGGLE_RADIUS}px`;
  if (n <= 1) return r;
  if (i === 0) return `${r} 0 0 ${r}`;
  if (i === n - 1) return `0 ${r} ${r} 0`;
  return 0;
}
