import Box from '@mui/material/Box';
import { type PointerEvent as ReactPointerEvent, useCallback, useRef, useState } from 'react';

// The plugin's "Ref -18 dB ▲▼" box (webui NumericDragInput) sized for a finger: drag up or down
// on the value to step it, tap the value to type one, tap ▲ / ▼ to step by one.

/** Drag distance per step: larger than the plugin's 4 px so a thumb can land on a value. */
const PIXELS_PER_STEP = 10;
const DRAG_THRESHOLD = 4;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * What the user typed, as a level in [min, max]. A range that is all at or below zero takes a
 * positive number as negative ("18" → -18): phone number pads often have no minus key.
 */
export function parseLevelInput(
  text: string,
  min: number,
  max: number,
  step: number,
): number | null {
  const cleaned = text.trim().replace(/[^0-9eE+\-.]/g, '');
  if (cleaned === '' || cleaned === '-' || cleaned === '+') return null;
  let n = Number.parseFloat(cleaned);
  if (!Number.isFinite(n)) return null;
  if (max <= 0 && n > 0) n = -n;
  const snapped = step > 0 ? Math.round(n / step) * step : n;
  return clamp(snapped, min, max);
}

export interface RefLevelControlProps {
  value: number;
  min: number;
  max: number;
  step: number;
  disabled?: boolean;
  /** A drag: begin, then values, then end (one gesture, as in the plugin). */
  onGestureBegin: () => void;
  onGestureValue: (value: number) => void;
  onGestureEnd: () => void;
  /** A single change (typed value, ▲ / ▼). */
  onCommit: (value: number) => void;
}

export function RefLevelControl({
  value,
  min,
  max,
  step,
  disabled = false,
  onGestureBegin,
  onGestureValue,
  onGestureEnd,
  onCommit,
}: RefLevelControlProps) {
  const [editing, setEditing] = useState(false);
  const drag = useRef<{ startY: number; startValue: number; last: number; moved: boolean } | null>(
    null,
  );

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (disabled || editing) return;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // No capture (the pointer is already gone): the drag still works while over the box.
      }
      drag.current = { startY: e.clientY, startValue: value, last: value, moved: false };
    },
    [disabled, editing, value],
  );

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const d = drag.current;
      if (!d) return;
      const dy = d.startY - e.clientY; // up = more
      if (!d.moved) {
        if (Math.abs(dy) < DRAG_THRESHOLD) return;
        d.moved = true;
        onGestureBegin();
      }
      const next = clamp(d.startValue + Math.trunc(dy / PIXELS_PER_STEP) * step, min, max);
      if (next !== d.last) {
        d.last = next;
        onGestureValue(next);
      }
    },
    [min, max, step, onGestureBegin, onGestureValue],
  );

  const onPointerUp = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const d = drag.current;
      drag.current = null;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      if (!d) return;
      if (d.moved) onGestureEnd();
      else if (e.type === 'pointerup') setEditing(true);
    },
    [onGestureEnd],
  );

  const stepBy = useCallback(
    (dir: 1 | -1) => {
      if (disabled) return;
      const next = clamp(value + dir * step, min, max);
      if (next !== value) onCommit(next);
    },
    [disabled, value, step, min, max, onCommit],
  );

  const finishEdit = useCallback(
    (text: string) => {
      setEditing(false);
      const next = parseLevelInput(text, min, max, step);
      if (next !== null && next !== value) onCommit(next);
    },
    [min, max, step, value, onCommit],
  );

  const arrow = {
    flex: 1,
    width: 30,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    p: 0,
    border: 'none',
    bgcolor: 'transparent',
    color: 'text.secondary',
    fontSize: '0.65rem',
    lineHeight: 1,
    cursor: 'pointer',
    WebkitTapHighlightColor: 'transparent',
    '&:active': { color: 'text.primary' },
    '&:disabled': { opacity: 0.4 },
  } as const;

  return (
    <Box
      sx={{
        display: 'inline-flex',
        alignItems: 'stretch',
        height: 34,
        borderRadius: 1,
        border: '1px solid',
        borderColor: 'divider',
        bgcolor: '#4d5961',
        overflow: 'hidden',
        flexShrink: 0,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Box
        role="spinbutton"
        aria-label="Reference level"
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 0.75,
          width: 112,
          pl: 1.25,
          pr: 0.5,
          touchAction: 'none',
          userSelect: 'none',
          cursor: 'ns-resize',
        }}
      >
        <Box component="span" sx={{ color: 'text.secondary', fontSize: '0.9rem' }}>
          Ref
        </Box>
        {editing ? (
          <Box
            component="input"
            // Opened by the user's tap to type a value: focus it so the number pad comes up.
            autoFocus
            inputMode="decimal"
            enterKeyHint="done"
            defaultValue={String(value)}
            onFocus={(e) => e.currentTarget.select()}
            onBlur={(e) => finishEdit(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
              else if (e.key === 'Escape') setEditing(false);
            }}
            sx={{
              width: 44,
              minWidth: 0,
              height: 24,
              px: 0.5,
              border: '1px solid rgba(255,255,255,0.25)',
              borderRadius: 0.5,
              bgcolor: 'rgba(0,0,0,0.25)',
              color: 'text.primary',
              font: 'inherit',
              fontSize: '0.95rem',
              fontWeight: 600,
              textAlign: 'right',
              outline: 'none',
            }}
          />
        ) : (
          <Box
            component="span"
            sx={{ minWidth: 30, textAlign: 'right', fontSize: '0.95rem', fontWeight: 600 }}
          >
            {value}
          </Box>
        )}
        <Box component="span" sx={{ color: 'text.secondary', fontSize: '0.85rem' }}>
          dB
        </Box>
      </Box>
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          borderLeft: '1px solid',
          borderColor: 'divider',
        }}
      >
        <Box
          component="button"
          type="button"
          aria-label="Reference level up"
          disabled={disabled || value >= max}
          onClick={() => stepBy(1)}
          sx={arrow}
        >
          ▲
        </Box>
        <Box
          component="button"
          type="button"
          aria-label="Reference level down"
          disabled={disabled || value <= min}
          onClick={() => stepBy(-1)}
          sx={arrow}
        >
          ▼
        </Box>
      </Box>
    </Box>
  );
}
