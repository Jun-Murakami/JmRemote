import Box from '@mui/material/Box';
import { darken, lighten } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { memo, useRef, useState } from 'react';
import { monoFontFamily, zeroColors, zeroControlColors } from '../../design';
import { useFrameCoalescer } from './frameCoalescer';

export interface FaderMark {
  /** Place on the travel, 0 = bottom, 1 = top. */
  pos: number;
  label: string;
}

interface ZeroVerticalFaderProps {
  /** Place of the thumb on the travel (0 = bottom, 1 = top), in the product's own curve. */
  position: number;
  /** Where a double tap puts it. */
  defaultPosition: number;
  marks: readonly FaderMark[];
  /** Text of the value box above the fader. */
  valueText: string;
  /** Typed text → position (null ignores the input). Without it the value box is read-only. */
  parseValue?: (text: string) => number | null;
  /** Below this position a drag snaps to 0 (MixCompare: the last 0.5 % means -∞). */
  snapBottom?: number;
  height?: number;
  disabled?: boolean;
  ariaLabel: string;
  onBegin: () => void;
  onChange: (position: number) => void;
  onEnd: () => void;
}

const COLUMN_WIDTH = 60;
const RAIL_WIDTH = 8;
const THUMB_W = 20;
const THUMB_H = 28;
const VALUE_BOX_H = 18;
const VALUE_BOX_GAP = 4;
/** From the fader's top to its rail (value box, gap, room for the thumb): what stands beside the
 *  fader (meters, scales) starts here to line up with the rail. */
export const ZERO_FADER_RAIL_TOP = VALUE_BOX_H + VALUE_BOX_GAP + THUMB_H / 2;
const DOUBLE_TAP_MS = 300;
const TAP_SLOP_PX = 10;

// Skin of the Zero series ParameterFader / MixCompare GainFader (rail, gradient track, glossy
// grooved thumb), built from the primary color as the plugins do.
const primary = zeroColors.primary;
const trackGradient = `linear-gradient(180deg, ${lighten(zeroColors.primaryLight, 0.15)} 0%, ${primary} 50%, ${darken(zeroColors.primaryDark, 0.15)} 100%)`;
const thumbGradient = `linear-gradient(180deg, ${lighten(primary, 0.9)} 0%, ${lighten(primary, 0.6)} 40%, ${lighten(primary, 0.2)} 60%, ${darken(primary, 0.2)} 100%)`;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

// The parts that move are positioned with an inline style (their sx never changes, so MUI makes
// each class once); a value in sx would make a new CSS rule for every position of a drag.
const RAIL_SX = {
  position: 'absolute',
  left: '50%',
  top: 0,
  bottom: 0,
  width: RAIL_WIDTH,
  ml: `${-RAIL_WIDTH / 2}px`,
  borderRadius: '2px',
  bgcolor: zeroControlColors.faderRail,
  border: `1px solid ${zeroControlColors.faderRailBorder}`,
} as const;
const FILL_SX = {
  position: 'absolute',
  left: '50%',
  bottom: 0,
  width: RAIL_WIDTH,
  ml: `${-RAIL_WIDTH / 2}px`,
  borderRadius: '2px',
  background: trackGradient,
} as const;
const THUMB_SX = {
  position: 'absolute',
  left: '50%',
  top: 0,
  width: THUMB_W,
  height: THUMB_H,
  ml: `${-THUMB_W / 2}px`,
  borderRadius: '4px',
  background: thumbGradient,
  border: '1px solid rgba(0,0,0,0.35)',
  boxShadow:
    '0 2px 4px rgba(0,0,0,0.45), inset 0 1px 0 rgba(255,255,255,0.7), inset 0 -2px 3px rgba(0,0,0,0.25)',
  overflow: 'hidden',
  boxSizing: 'border-box',
  pointerEvents: 'none',
  '&::before': {
    content: '""',
    position: 'absolute',
    left: 2,
    right: 2,
    top: 4,
    height: 9,
    borderRadius: '3px',
    background:
      'linear-gradient(180deg, rgba(255,255,255,0.85) 0%, rgba(255,255,255,0.35) 60%, rgba(255,255,255,0) 100%)',
  },
  '&::after': {
    content: '""',
    position: 'absolute',
    left: '20%',
    right: '20%',
    top: '34%',
    bottom: '30%',
    borderRadius: '2px',
    background:
      'repeating-linear-gradient(180deg, rgba(0,0,0,0.35) 0 1px, rgba(255,255,255,0.38) 1px 2px, rgba(0,0,0,0) 2px 6px)',
    boxShadow: '0 0 0 1px rgba(0,0,0,0.08) inset',
  },
} as const;

/** The rail and the scale labels: drawn once, not on every move (memo: same marks). */
const FaderScale = memo(function FaderScale({ marks }: { marks: readonly FaderMark[] }) {
  return (
    <>
      <Box sx={RAIL_SX} />
      {marks.map((m) => (
        <Typography
          key={m.label}
          component="span"
          sx={{
            position: 'absolute',
            left: 'calc(50% + 16px)',
            bottom: `${clamp01(m.pos) * 100}%`,
            transform: 'translateY(50%)',
            fontSize: '9px',
            lineHeight: 1,
            color: 'text.primary',
            pointerEvents: 'none',
            userSelect: 'none',
          }}
        >
          {m.label}
        </Typography>
      ))}
    </>
  );
});

/**
 * Vertical fader of the Zero series for touch:
 * - relative drag (a touch never makes the value jump; the distance moved changes it),
 * - double tap resets to `defaultPosition`,
 * - strict pointer tracking: one finger at a time, the gesture always ends (up / cancel / lost capture),
 * - the value box above it can be tapped to type a value when `parseValue` is given.
 */
export function ZeroVerticalFader({
  position,
  defaultPosition,
  marks,
  valueText,
  parseValue,
  snapBottom = 0,
  height = 140,
  disabled = false,
  ariaLabel,
  onBegin,
  onChange,
  onEnd,
}: ZeroVerticalFaderProps) {
  const pointerRef = useRef<number | null>(null);
  // `begun`: the DAW gesture starts only when the finger moves (or on a double tap), so a stray
  // tap never leaves an empty automation touch.
  const dragRef = useRef({ startY: 0, startX: 0, startPos: 0, moved: false, begun: false });
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const [editing, setEditing] = useState<string | null>(null);

  const pos = clamp01(position);
  const thumbCenter = height - pos * height;
  // A drag applies its latest position once per frame.
  const moves = useFrameCoalescer(onChange);

  const finish = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerRef.current !== e.pointerId) return;
    pointerRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId))
      e.currentTarget.releasePointerCapture(e.pointerId);
    moves.flush();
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
        width: COLUMN_WIDTH,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        opacity: disabled ? 0.45 : 1,
      }}
    >
      {/* Value box (as the plugin's number field) */}
      <Box
        component="input"
        type="text"
        aria-label={`${ariaLabel} value`}
        readOnly={!parseValue || disabled}
        value={editing ?? valueText}
        onFocus={(e: React.FocusEvent<HTMLInputElement>) => {
          if (!parseValue || disabled) return;
          setEditing(valueText === '-∞' ? '' : valueText);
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
          mb: `${VALUE_BOX_GAP}px`,
          width: 45,
          // A fixed height (an input's own differs per browser): meters line up with the rail.
          boxSizing: 'border-box',
          height: VALUE_BOX_H,
          lineHeight: '12px',
          p: '2px 4px',
          fontFamily: monoFontFamily,
          fontSize: '10px',
          textAlign: 'center',
          color: 'text.primary',
          bgcolor: zeroControlColors.valueBox,
          border: `1px solid ${zeroControlColors.faderRailBorder}`,
          borderRadius: '2px',
          outline: 'none',
          '&:focus': { borderColor: zeroColors.primary },
        }}
      />
      <Box
        role="slider"
        aria-label={ariaLabel}
        aria-orientation="vertical"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pos * 100)}
        aria-valuetext={valueText}
        onPointerDown={(e) => {
          if (disabled || pointerRef.current !== null) return;
          pointerRef.current = e.pointerId;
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
          if (!d.moved && Math.abs(e.clientY - d.startY) < 3 && Math.abs(e.clientX - d.startX) < 3)
            return;
          d.moved = true;
          if (!d.begun) {
            d.begun = true;
            onBegin();
          }
          let next = clamp01(d.startPos + (d.startY - e.clientY) / height);
          if (next <= snapBottom) next = 0;
          moves.set(next);
        }}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
        sx={{
          position: 'relative',
          width: '100%',
          height,
          // Room for the thumb at both ends, as the plugin's 14 px below the slider.
          my: `${THUMB_H / 2}px`,
          touchAction: 'none',
          cursor: disabled ? 'default' : 'ns-resize',
        }}
      >
        <FaderScale marks={marks} />
        {/* Filled part */}
        <Box sx={FILL_SX} style={{ height: pos * height }} />
        {/* Thumb */}
        <Box sx={THUMB_SX} style={{ top: thumbCenter - THUMB_H / 2 }} />
      </Box>
    </Box>
  );
}
