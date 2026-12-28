import Box from '@mui/material/Box';
import { useRef, useState } from 'react';
import { monoFontFamily, zeroControlColors } from '../../design';

// The Zero series rotary knob (ZeroEQ's Knob: a 240° arc from 8 to 4 o'clock, filled in the band
// colour) for the phone: drag up / down to turn it, double-tap for the default, tap the value to
// type one. Horizontal swipes are left to the page (touch-action: pan-x), so a row of knobs can
// scroll sideways while each knob still turns with vertical drags.

const DOUBLE_TAP_MS = 320;
const TAP_SLOP_PX = 10;
const START_CLOCK = 240;
const TOTAL_SWEEP = 240;

const clamp01 = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));

/** Class of the unit beside the value: a parent hides or shows it by its own width (ZeroEQ's
 *  band columns show it only when there is room, like the plugin's non-compact layout). */
export const ZERO_KNOB_SUFFIX_CLASS = 'zero-knob-suffix';

/** Height of the value box above the knob (border included). */
export const ZERO_KNOB_VALUE_BOX_H = 16;
const VALUE_BOX_H = ZERO_KNOB_VALUE_BOX_H;
/** Between the value box and the knob: the box has room around its text, so it goes a little over
 *  the knob's box and the value stays close to its own arc. */
export const ZERO_KNOB_VALUE_GAP = -2;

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

export interface ZeroKnobProps {
  /** 0..1. */
  position: number;
  defaultPosition: number;
  color: string;
  ariaLabel: string;
  valueText: string;
  /** Typed text → position, or null to ignore it. Without it the value cannot be typed. */
  parseValue?: (text: string) => number | null;
  /** Diameter in px. */
  size?: number;
  /** Width of the value box above the knob. */
  valueWidth?: number;
  /** Unit drawn faintly just right of the value box ('dB', 'Hz'), outside it. */
  suffix?: string;
  /**
   * How far (px) what follows the knob moves up into the space at its bottom, where the 240° arc
   * is open and nothing is drawn. 0 keeps the knob's whole box.
   */
  bottomTrim?: number;
  /** Vertical drag in px that turns the knob from end to end. */
  dragRange?: number;
  disabled?: boolean;
  /** Drawn faded but still usable (a band that is switched off). */
  dimmed?: boolean;
  onBegin: () => void;
  onChange: (position: number) => void;
  onEnd: () => void;
}

export function ZeroKnob({
  position,
  defaultPosition,
  color,
  ariaLabel,
  valueText,
  parseValue,
  size = 34,
  valueWidth = 46,
  suffix,
  bottomTrim = 0,
  dragRange = 180,
  disabled = false,
  dimmed = false,
  onBegin,
  onChange,
  onEnd,
}: ZeroKnobProps) {
  const pointerRef = useRef<number | null>(null);
  const dragRef = useRef({ startY: 0, startX: 0, startPos: 0, moved: false, begun: false });
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);

  const pos = clamp01(position);
  const thickness = Math.max(3, Math.round(size * 0.15));
  const r = (size - thickness) / 2 - 1;
  const c = size / 2;
  const trackD = arcPath(c, c, r, START_CLOCK, TOTAL_SWEEP);
  const valueD = pos > 0.001 ? arcPath(c, c, r, START_CLOCK, TOTAL_SWEEP * pos) : null;
  const tip = polar(c, c, r - thickness / 2 - 2, START_CLOCK + TOTAL_SWEEP * pos);

  const finish = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerRef.current !== e.pointerId) return;
    pointerRef.current = null;
    const d = dragRef.current;
    if (!d.moved && e.type === 'pointerup') {
      const last = lastTapRef.current;
      const now = performance.now();
      if (
        last &&
        now - last.time < DOUBLE_TAP_MS &&
        Math.abs(e.clientX - last.x) < TAP_SLOP_PX &&
        Math.abs(e.clientY - last.y) < TAP_SLOP_PX
      ) {
        lastTapRef.current = null;
        onBegin();
        onChange(clamp01(defaultPosition));
        onEnd();
        return;
      }
      lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };
    }
    if (d.begun) onEnd();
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
        opacity: disabled ? 0.35 : dimmed ? 0.5 : 1,
      }}
    >
      <Box sx={{ position: 'relative', mb: `${ZERO_KNOB_VALUE_GAP}px` }}>
        <Box
          component="input"
          type="text"
          aria-label={`${ariaLabel} value`}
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
            display: 'block',
            width: valueWidth,
            // A fixed height: an input's own height differs per browser (taller on iOS Safari), and
            // the band strip is sized from these rows.
            boxSizing: 'border-box',
            height: VALUE_BOX_H,
            lineHeight: `${VALUE_BOX_H - 2}px`,
            p: '0 2px',
            fontFamily: monoFontFamily,
            fontSize: '10px',
            textAlign: 'center',
            color: 'text.primary',
            bgcolor: 'transparent',
            border: '1px solid transparent',
            borderRadius: '2px',
            outline: 'none',
            '&:focus': {
              bgcolor: zeroControlColors.valueBox,
              borderColor: zeroControlColors.faderRailBorder,
            },
          }}
        />
        {suffix && (
          <Box
            component="span"
            aria-hidden="true"
            className={ZERO_KNOB_SUFFIX_CLASS}
            sx={{
              // As the plugin's InlineNumberInput: outside the box on the right, the text colour
              // made faint (a light grey), not the band colour.
              position: 'absolute',
              left: '100%',
              top: '50%',
              transform: 'translateY(-50%)',
              ml: '-5px',
              fontSize: '9px',
              lineHeight: 1,
              color: 'text.primary',
              opacity: 0.38,
              pointerEvents: 'none',
              whiteSpace: 'nowrap',
            }}
          >
            {suffix}
          </Box>
        )}
      </Box>
      <Box
        role="slider"
        aria-label={ariaLabel}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pos * 100)}
        aria-valuetext={valueText}
        onPointerDown={(e) => {
          if (disabled) return;
          // A pointer whose release never arrived (no capture held) must not lock the knob.
          const held = pointerRef.current;
          if (held !== null && e.currentTarget.hasPointerCapture(held)) return;
          pointerRef.current = e.pointerId;
          // Capture at once so a fast drag still reaches the knob; with pan-x a horizontal
          // swipe still scrolls the row (the browser cancels the pointer).
          e.currentTarget.setPointerCapture(e.pointerId);
          dragRef.current = {
            startY: e.clientY,
            startX: e.clientX,
            startPos: pos,
            moved: false,
            begun: false,
          };
        }}
        onPointerMove={(e) => {
          if (pointerRef.current !== e.pointerId) return;
          const d = dragRef.current;
          const dy = d.startY - e.clientY;
          if (!d.moved && Math.abs(dy) < 4) return;
          d.moved = true;
          if (!d.begun) {
            d.begun = true;
            onBegin();
          }
          onChange(clamp01(d.startPos + dy / dragRange));
        }}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
        sx={{
          width: size,
          height: size,
          touchAction: 'pan-x',
          cursor: disabled ? 'default' : 'ns-resize',
          userSelect: 'none',
          WebkitUserSelect: 'none',
        }}
        style={{ marginBottom: -bottomTrim }}
      >
        <svg width={size} height={size} style={{ display: 'block' }} aria-hidden="true">
          <path
            d={trackD}
            stroke="rgba(255,255,255,0.10)"
            strokeWidth={thickness}
            fill="none"
            strokeLinecap="round"
          />
          {valueD && <path d={valueD} stroke={color} strokeWidth={thickness} fill="none" />}
          <circle cx={tip.x} cy={tip.y} r={1.6} fill="rgba(255,255,255,0.85)" />
        </svg>
      </Box>
    </Box>
  );
}
