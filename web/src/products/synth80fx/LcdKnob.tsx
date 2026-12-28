import Box from '@mui/material/Box';
import { useRef } from 'react';
import { openValueEntry, useLongPress } from '../../core';
import { monoFontFamily } from '../../design';
import { LCD_FILL, LCD_INK } from './lcd';

// Synth-80's effect knob (webui/src/components/EffectKnob.tsx + Knob.tsx) for the phone: the same
// drawing on the LCD (a 240° arc, a recessed track, the value in the active-tab blue, a ▼ marker on
// bipolar knobs), the uppercase label on top and the value in Red Hat Mono between it and the knob
// (the plugin puts it over the knob's lower gap). Drag up / down to turn it; double-tap for the
// default; tap the value, or hold the knob, to type one (the value box,
// core/components/ValueEntryBox).

const START_CLOCK = 240;
const TOTAL_SWEEP = 240;
const CENTER_CLOCK = START_CLOCK + TOTAL_SWEEP / 2;
/** Vertical drag across the full range (the plugin uses 200 px). */
const PX_PER_FULL_RANGE = 200;
const MOVE_THRESHOLD_PX = 3;
const DOUBLE_TAP_MS = 320;

const clamp01 = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));

function polar(cx: number, cy: number, r: number, clockDeg: number) {
  const a = ((clockDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
}

function arcPath(cx: number, cy: number, r: number, startClock: number, sweepDeg: number) {
  const start = polar(cx, cy, r, startClock);
  const end = polar(cx, cy, r, startClock + sweepDeg);
  const largeArc = sweepDeg > 180 ? 1 : 0;
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
}

/** The plugin's Knob drawing (track, value arc, bipolar ▼). */
function KnobArc({ value, size, bipolar }: { value: number; size: number; bipolar: boolean }) {
  const v = clamp01(value);
  const thickness = 5;
  const r = (size - thickness) / 2 - 1;
  const c = size / 2;
  let valueD: string | null = null;
  const atCenter = bipolar && Math.abs(v - 0.5) < 0.0001;
  if (bipolar) {
    if (!atCenter) {
      const sweep = (TOTAL_SWEEP / 2) * Math.abs(v - 0.5) * 2;
      valueD =
        v > 0.5
          ? arcPath(c, c, r, CENTER_CLOCK, sweep)
          : arcPath(c, c, r, CENTER_CLOCK - sweep, sweep);
    }
  } else if (v > 0.001) {
    valueD = arcPath(c, c, r, START_CLOCK, TOTAL_SWEEP * v);
  }
  const markerW = Math.max(4, Math.round(size * 0.12));
  const markerH = Math.max(3, Math.round(size * 0.09));
  const tipY = c - r - thickness / 2 - 3;
  const marker = `${c - markerW / 2},${tipY - markerH} ${c + markerW / 2},${tipY - markerH} ${c},${tipY}`;
  return (
    <svg
      width={size}
      height={size}
      style={{ display: 'block', overflow: 'visible' }}
      aria-hidden="true"
    >
      <path
        d={arcPath(c, c, r, START_CLOCK, TOTAL_SWEEP)}
        stroke="rgba(0,0,0,0.18)"
        strokeWidth={thickness}
        fill="none"
        strokeLinecap="round"
      />
      {valueD && (
        <path
          d={valueD}
          stroke={LCD_FILL}
          strokeWidth={thickness}
          fill="none"
          strokeLinecap="butt"
        />
      )}
      {bipolar && <polygon points={marker} fill={atCenter ? LCD_FILL : 'rgba(255,255,255,0.18)'} />}
    </svg>
  );
}

export interface LcdKnobProps {
  label: string;
  position: number;
  defaultPosition: number;
  bipolar?: boolean;
  size: number;
  valueText: string;
  /** Typed text → position, or null when it cannot be read. */
  parseValue?: (text: string) => number | null;
  /** The value as the box starts with it (default: valueText). */
  entryText?: string;
  /** The value's unit (a note in the box). */
  unit?: string;
  /** The value may be negative, or a name: the keyboard has letters and signs. */
  signed?: boolean;
  disabled?: boolean;
  /** Narrow cells (eight knobs in one row): the plugin's 10 px label and value. */
  compact?: boolean;
  onBegin: () => void;
  onChange: (position: number) => void;
  onEnd: () => void;
}

export function LcdKnob({
  label,
  position,
  defaultPosition,
  bipolar = false,
  size,
  valueText,
  parseValue,
  entryText,
  unit,
  signed = false,
  disabled = false,
  compact = false,
  onBegin,
  onChange,
  onEnd,
}: LcdKnobProps) {
  const pointerRef = useRef<number | null>(null);
  const dragRef = useRef({ startY: 0, startX: 0, startPos: 0, moved: false });
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const lines = label.split('\n');
  const canType = parseValue !== undefined && !disabled;
  /** The knob being held (the box opens by it). */
  const heldRef = useRef<HTMLElement | null>(null);

  const openEntry = (anchor: Element | null) => {
    if (!parseValue) return;
    openValueEntry({
      anchor,
      title: lines.join(' '),
      modes: [
        {
          id: 'value',
          label: unit || 'Value',
          initialText: entryText ?? valueText,
          hint: unit ? `In ${unit}` : undefined,
          keyboard: signed || !/^\d*\.?\d+$/.test(entryText ?? valueText) ? 'text' : 'decimal',
        },
      ],
      commit: (text) => {
        const next = parseValue(text);
        if (next === null || !Number.isFinite(next)) return `Could not read "${text}".`;
        onBegin();
        onChange(clamp01(next));
        onEnd();
        return null;
      },
    });
  };
  // Holding the knob without moving it opens the value box (nothing has begun: a turn begins on
  // the first move).
  const longPress = useLongPress(() => {
    if (pointerRef.current === null || dragRef.current.moved) return;
    openEntry(heldRef.current);
  });

  const finish = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerRef.current !== e.pointerId) return;
    pointerRef.current = null;
    if (longPress.consumeFired()) return;
    const d = dragRef.current;
    if (d.moved) {
      onEnd();
      return;
    }
    if (e.type !== 'pointerup') return;
    const now = performance.now();
    const last = lastTapRef.current;
    if (
      last &&
      now - last.time < DOUBLE_TAP_MS &&
      Math.abs(e.clientX - last.x) < 10 &&
      Math.abs(e.clientY - last.y) < 10
    ) {
      lastTapRef.current = null;
      onBegin();
      onChange(clamp01(defaultPosition));
      onEnd();
      return;
    }
    lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };
  };

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        color: LCD_INK,
        opacity: disabled ? 0.45 : 1,
        userSelect: 'none',
        WebkitUserSelect: 'none',
      }}
    >
      <Box
        sx={{
          fontSize: compact ? '10px' : '11px',
          fontWeight: 700,
          letterSpacing: compact ? '0.06em' : '0.08em',
          textTransform: 'uppercase',
          textAlign: 'center',
          lineHeight: 1.1,
          minHeight: '2.2em',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'flex-start',
          textShadow: '0 1px 1px rgba(0,0,0,0.28)',
          mb: '2px',
        }}
      >
        {lines.map((l, i) => (
          // The label's lines by position: a fixed list that never reorders (a blank
          // placeholder's lines are all the same text).
          // biome-ignore lint/suspicious/noArrayIndexKey: positional lines of one label
          <span key={i}>{l}</span>
        ))}
      </Box>
      <Box
        component={canType ? 'button' : 'div'}
        type={canType ? 'button' : undefined}
        aria-label={canType ? `${lines.join(' ')} value` : undefined}
        onClick={
          canType ? (e: React.MouseEvent<HTMLElement>) => openEntry(e.currentTarget) : undefined
        }
        sx={{
          // Room for a bipolar knob's ▼ above the arc, kept for every knob so a row lines up.
          mb: `${Math.max(3, Math.round(size * 0.09)) + 2}px`,
          width: compact ? '100%' : Math.max(64, size + 16),
          height: 18,
          boxSizing: 'border-box',
          p: '0 2px',
          fontFamily: monoFontFamily,
          fontSize: compact ? '10px' : '11px',
          fontWeight: 700,
          lineHeight: '16px',
          textAlign: 'center',
          color: '#000',
          bgcolor: 'transparent',
          border: '1px solid transparent',
          borderRadius: '2px',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          cursor: canType ? 'pointer' : undefined,
          touchAction: 'manipulation',
        }}
      >
        {valueText}
      </Box>
      <Box
        role="slider"
        aria-label={lines.join(' ')}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(clamp01(position) * 100)}
        aria-valuetext={valueText}
        onPointerDown={(e) => {
          if (disabled) return;
          const held = pointerRef.current;
          if (held !== null && e.currentTarget.hasPointerCapture(held)) return;
          pointerRef.current = e.pointerId;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // The drag still follows the pointer while it stays over the control.
          }
          dragRef.current = {
            startY: e.clientY,
            startX: e.clientX,
            startPos: clamp01(position),
            moved: false,
          };
          heldRef.current = e.currentTarget;
          if (canType) longPress.start();
        }}
        onPointerMove={(e) => {
          if (pointerRef.current !== e.pointerId) return;
          const d = dragRef.current;
          const dy = d.startY - e.clientY;
          if (!d.moved && Math.abs(dy) < MOVE_THRESHOLD_PX) return;
          if (!d.moved) {
            d.moved = true;
            longPress.cancel();
            onBegin();
          }
          onChange(clamp01(d.startPos + dy / PX_PER_FULL_RANGE));
        }}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
        sx={{
          touchAction: 'none',
          cursor: disabled ? 'default' : 'ns-resize',
          // The arc is open at the bottom: that part of its box is empty, so it takes no room (all
          // but 3 px: the box must not reach past the LCD's end, or the page scrolls).
          mb: `${3 - Math.round(size * 0.225)}px`,
        }}
      >
        <KnobArc value={position} size={size} bipolar={bipolar} />
      </Box>
    </Box>
  );
}
