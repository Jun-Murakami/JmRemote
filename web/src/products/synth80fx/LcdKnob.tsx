import Box from '@mui/material/Box';
import { useRef, useState } from 'react';
import { monoFontFamily } from '../../design';
import { LCD_FILL, LCD_INK } from './lcd';

// Synth-80's effect knob (webui/src/components/EffectKnob.tsx + Knob.tsx) for the phone: the same
// drawing on the LCD (a 240° arc, a recessed track, the value in the active-tab blue, a ▼ marker on
// bipolar knobs), the uppercase label above and the value in Red Hat Mono over its lower gap.
// Drag up / down to turn it; double-tap for the default; tap the value to type one.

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
  /** Typed text → position, or null to ignore it. */
  parseValue?: (text: string) => number | null;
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
  disabled = false,
  compact = false,
  onBegin,
  onChange,
  onEnd,
}: LcdKnobProps) {
  const pointerRef = useRef<number | null>(null);
  const dragRef = useRef({ startY: 0, startX: 0, startPos: 0, moved: false });
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const lines = label.split('\n');

  const finish = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerRef.current !== e.pointerId) return;
    pointerRef.current = null;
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

  const commitTyped = () => {
    if (editing === null) return;
    const next = parseValue?.(editing.trim());
    setEditing(null);
    if (next === null || next === undefined || !Number.isFinite(next)) return;
    onBegin();
    onChange(clamp01(next));
    onEnd();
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
          // Room for a bipolar knob's ▼ above the arc, kept for every knob so a row lines up.
          mb: `${Math.max(3, Math.round(size * 0.09)) + 5}px`,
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
          e.currentTarget.setPointerCapture(e.pointerId);
          dragRef.current = {
            startY: e.clientY,
            startX: e.clientX,
            startPos: clamp01(position),
            moved: false,
          };
        }}
        onPointerMove={(e) => {
          if (pointerRef.current !== e.pointerId) return;
          const d = dragRef.current;
          const dy = d.startY - e.clientY;
          if (!d.moved && Math.abs(dy) < MOVE_THRESHOLD_PX) return;
          if (!d.moved) {
            d.moved = true;
            onBegin();
          }
          onChange(clamp01(d.startPos + dy / PX_PER_FULL_RANGE));
        }}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
        sx={{ touchAction: 'none', cursor: disabled ? 'default' : 'ns-resize' }}
      >
        <KnobArc value={position} size={size} bipolar={bipolar} />
      </Box>
      <Box
        component="input"
        type="text"
        aria-label={`${lines.join(' ')} value`}
        readOnly={!parseValue || disabled}
        value={editing ?? valueText}
        onFocus={(e: React.FocusEvent<HTMLInputElement>) => {
          if (!parseValue || disabled) return;
          setEditing(valueText);
          e.currentTarget.select();
        }}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEditing(e.target.value)}
        onBlur={commitTyped}
        onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') {
            setEditing(null);
            e.currentTarget.blur();
          }
        }}
        sx={{
          position: 'relative',
          zIndex: 1,
          // Over the knob's lower gap, as the plugin's readout.
          mt: `-${Math.max(0, Math.round(size * 0.225 - 2))}px`,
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
          outline: 'none',
          '&:focus': { bgcolor: 'rgba(255,255,255,0.55)', borderColor: LCD_INK },
        }}
      />
    </Box>
  );
}
