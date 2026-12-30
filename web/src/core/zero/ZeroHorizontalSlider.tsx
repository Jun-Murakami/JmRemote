import Box from '@mui/material/Box';
import { alpha } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { memo, type ReactNode, useRef } from 'react';
import { zeroColors } from '../../design';
import { useFrameCoalescer } from './frameCoalescer';

export interface SliderMark {
  /** Place on the track, 0 = left, 1 = right. */
  pos: number;
  label: string;
}

interface ZeroHorizontalSliderProps {
  /** Place of the thumb, 0..1, in the product's own curve. */
  position: number;
  marks?: readonly SliderMark[];
  disabled?: boolean;
  /** Track and thumb color (MixCompare's seek bar turns amber while synced to the host). */
  color?: string;
  /** Which end the filled part starts from: 'right' for an amount counted down from 0 (ZeroGate's
   *  Range). */
  fillFrom?: 'left' | 'right';
  ariaLabel: string;
  ariaValueText?: string;
  onBegin: () => void;
  onChange: (position: number) => void;
  onEnd: () => void;
  /** Drawn over the track, under the thumb (e.g. a loop region); positioned against the track box. */
  overlay?: ReactNode;
}

const TRACK_H = 3;
const THUMB = 12;
/** Touch target height: the visible track is thin, the finger needs more. */
const HIT_H = 28;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

// The filled part and the thumb move with an inline style (their sx never changes, so MUI makes
// each class once); a value in sx would make a new CSS rule for every position of a drag.
const FILL_SX = {
  position: 'absolute',
  top: -TRACK_H / 2,
  height: TRACK_H,
  borderRadius: TRACK_H / 2,
} as const;
const THUMB_SX = {
  position: 'absolute',
  top: -THUMB / 2,
  width: THUMB,
  height: THUMB,
  ml: `${-THUMB / 2}px`,
  borderRadius: '50%',
  boxShadow: '0 1px 3px rgba(0,0,0,0.4)',
  pointerEvents: 'none',
} as const;

/** The rail and the mark dots on the track: drawn once, not on every move (memo). */
const SliderRail = memo(function SliderRail({
  color,
  marks,
}: {
  color: string;
  marks: readonly SliderMark[] | undefined;
}) {
  return (
    <>
      <Box
        sx={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: -TRACK_H / 2,
          height: TRACK_H,
          borderRadius: TRACK_H / 2,
          bgcolor: alpha(color, 0.5),
        }}
      />
      {marks?.map((m) => (
        <Box
          key={m.label}
          sx={{
            position: 'absolute',
            left: `${clamp01(m.pos) * 100}%`,
            top: -1,
            width: 2,
            height: 2,
            ml: '-1px',
            borderRadius: '50%',
            bgcolor: 'rgba(0,0,0,0.45)',
          }}
        />
      ))}
    </>
  );
});

/** The mark labels under the track (memo: same marks). */
const SliderLabels = memo(function SliderLabels({ marks }: { marks: readonly SliderMark[] }) {
  return (
    <Box sx={{ position: 'relative', height: 14, mx: `${THUMB / 2}px`, mt: '-6px' }}>
      {marks.map((m, i) => (
        <Typography
          key={m.label}
          component="span"
          sx={{
            position: 'absolute',
            left: `${clamp01(m.pos) * 100}%`,
            // First and last labels stay inside the box.
            transform:
              i === 0
                ? 'translateX(-30%)'
                : i === marks.length - 1
                  ? 'translateX(-70%)'
                  : 'translateX(-50%)',
            fontSize: '0.7rem',
            lineHeight: 1.4,
            color: 'text.primary',
            whiteSpace: 'nowrap',
            userSelect: 'none',
          }}
        >
          {m.label}
        </Typography>
      ))}
    </Box>
  );
});

/**
 * Horizontal slider of the Zero series (HorizontalParameter, MixCompare's seek and LPF sliders):
 * 3 px track over a half-transparent rail, 12 px thumb, small mark labels underneath. On a touch
 * screen a tap moves the thumb there and dragging follows the finger; the thumb is always shown
 * (no hover on phones).
 */
export function ZeroHorizontalSlider({
  position,
  marks,
  disabled = false,
  color = zeroColors.primary,
  fillFrom = 'left',
  ariaLabel,
  ariaValueText,
  onBegin,
  onChange,
  onEnd,
  overlay,
}: ZeroHorizontalSliderProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const pointerRef = useRef<number | null>(null);
  const pos = clamp01(position);
  // A drag applies its latest position once per frame.
  const moves = useFrameCoalescer(onChange);

  const posFromX = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return pos;
    return clamp01((clientX - rect.left) / rect.width);
  };

  const finish = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerRef.current !== e.pointerId) return;
    pointerRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId))
      e.currentTarget.releasePointerCapture(e.pointerId);
    moves.flush();
    onEnd();
  };

  return (
    <Box sx={{ width: '100%', opacity: disabled ? 0.4 : 1 }}>
      <Box
        role="slider"
        aria-label={ariaLabel}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pos * 100)}
        aria-valuetext={ariaValueText}
        aria-disabled={disabled}
        onPointerDown={(e) => {
          if (disabled || pointerRef.current !== null) return;
          pointerRef.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          onBegin();
          onChange(posFromX(e.clientX));
        }}
        onPointerMove={(e) => {
          if (pointerRef.current !== e.pointerId) return;
          moves.set(posFromX(e.clientX));
        }}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
        sx={{
          position: 'relative',
          height: HIT_H,
          mx: `${THUMB / 2}px`,
          touchAction: 'none',
          cursor: disabled ? 'default' : 'pointer',
        }}
      >
        <Box ref={trackRef} sx={{ position: 'absolute', left: 0, right: 0, top: '50%', height: 0 }}>
          {overlay}
          <SliderRail color={color} marks={marks} />
          {/* Filled part */}
          <Box
            sx={FILL_SX}
            style={{
              left: fillFrom === 'left' ? 0 : `${pos * 100}%`,
              right: fillFrom === 'left' ? `${(1 - pos) * 100}%` : 0,
              backgroundColor: color,
            }}
          />
          {/* Thumb */}
          <Box sx={THUMB_SX} style={{ left: `${pos * 100}%`, backgroundColor: color }} />
        </Box>
      </Box>
      {marks && marks.length > 0 && <SliderLabels marks={marks} />}
    </Box>
  );
}
