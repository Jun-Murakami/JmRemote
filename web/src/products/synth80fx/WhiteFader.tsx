import Box from '@mui/material/Box';
import { useRef } from 'react';
import { openValueEntry, useLongPress } from '../../core';
import { monoFontFamily } from '../../design';

// Synth-80's white master fader (webui/src/components/ParamFader.tsx, color="white"): a grey rail
// with a white track, the dark fader cap with a white centre line, ticks on both sides of the rail
// with the dB labels on the left, "VOLUME" above and the value with its unit between it and the
// rail (the plugin puts the value below). Sized up a little for a finger. Relative drag (a touch
// never makes the value jump), double tap for the default, tap the value or hold the fader to type
// one (the value box).

export interface WhiteFaderMark {
  /** Place on the travel, 0 = bottom, 1 = top. */
  pos: number;
  label: string;
}

interface WhiteFaderProps {
  label: string;
  position: number;
  defaultPosition: number;
  marks: readonly WhiteFaderMark[];
  value: string;
  unit?: string;
  parseValue?: (text: string) => number | null;
  height: number;
  disabled?: boolean;
  onBegin: () => void;
  onChange: (position: number) => void;
  onEnd: () => void;
}

const RAIL_W = 6;
const RAIL_HALF = RAIL_W / 2;
const SCALE_GAP = 2;
const TICK_W = 6;
const LABEL_W = 18;
const THUMB_W = 18;
const THUMB_H = 30;
const COLUMN_W = 64;
const LABEL_H = 12;
const VALUE_H = 18;
const ROW_GAP = 4;
/** From the fader's top to its rail (label, value, room for the cap): a meter beside it starts here
 *  to line up with the rail. */
export const WHITE_FADER_RAIL_TOP = LABEL_H + ROW_GAP + VALUE_H + ROW_GAP + THUMB_H / 2;
const DOUBLE_TAP_MS = 300;
const TAP_SLOP_PX = 10;
const SILK = 'rgba(230,238,242,0.92)';
const THUMB_BODY_GRAD =
  'linear-gradient(180deg, #5e5e5e 0%, #494949 45%, #3a3a3a 70%, #2e2e2e 100%)';
const TRACK_GRAD = 'linear-gradient(180deg, #ffffff 0%, #e0e0e0 50%, #b8b8b8 100%)';

const clamp01 = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));

export function WhiteFader({
  label,
  position,
  defaultPosition,
  marks,
  value,
  unit,
  parseValue,
  height,
  disabled = false,
  onBegin,
  onChange,
  onEnd,
}: WhiteFaderProps) {
  const pointerRef = useRef<number | null>(null);
  const dragRef = useRef({
    startY: 0,
    startX: 0,
    startPos: 0,
    moved: false,
    begun: false,
    /** Screen px per layout px (a scaled panel, e.g. the Synth-80 editor shrunk to fit). */
    scale: 1,
  });
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const pos = clamp01(position);
  const canType = parseValue !== undefined && !disabled;
  /** The fader being held (the box opens by it). */
  const heldRef = useRef<HTMLElement | null>(null);

  const openEntry = (anchor: Element | null) => {
    if (!parseValue) return;
    openValueEntry({
      anchor,
      title: label,
      modes: [
        {
          id: 'value',
          label: unit || 'Value',
          initialText: value,
          hint: unit ? `In ${unit}` : undefined,
          keyboard: 'text',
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
  // Holding the fader without moving it opens the value box (a drag begins on the first move).
  const longPress = useLongPress(() => {
    if (pointerRef.current === null || dragRef.current.moved) return;
    openEntry(heldRef.current);
  });

  const finish = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerRef.current !== e.pointerId) return;
    pointerRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId))
      e.currentTarget.releasePointerCapture(e.pointerId);
    if (longPress.consumeFired()) return;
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

  const tickSx = {
    position: 'absolute',
    width: TICK_W,
    height: '1px',
    borderRadius: 1,
    bgcolor: 'rgba(230,238,242,0.78)',
    transform: 'translateY(50%)',
  } as const;

  return (
    <Box
      sx={{
        width: COLUMN_W,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        opacity: disabled ? 0.45 : 1,
        userSelect: 'none',
        WebkitUserSelect: 'none',
      }}
    >
      <Box
        sx={{
          fontSize: '11px',
          color: 'text.primary',
          textTransform: 'uppercase',
          letterSpacing: '0.06em',
          height: LABEL_H,
          lineHeight: `${LABEL_H}px`,
          mb: `${ROW_GAP}px`,
        }}
      >
        {label}
      </Box>
      <Box
        component={canType ? 'button' : 'div'}
        type={canType ? 'button' : undefined}
        aria-label={canType ? `${label} value` : undefined}
        onClick={
          canType ? (e: React.MouseEvent<HTMLElement>) => openEntry(e.currentTarget) : undefined
        }
        sx={{
          display: 'block',
          mb: `${ROW_GAP}px`,
          width: COLUMN_W,
          height: VALUE_H,
          boxSizing: 'border-box',
          p: '0 2px',
          fontFamily: monoFontFamily,
          fontSize: '11px',
          lineHeight: '16px',
          textAlign: 'center',
          color: 'text.primary',
          bgcolor: 'transparent',
          border: '1px solid transparent',
          borderRadius: '2px',
          whiteSpace: 'nowrap',
          cursor: canType ? 'pointer' : undefined,
          touchAction: 'manipulation',
        }}
      >
        {unit ? `${value} ${unit}` : value}
      </Box>
      <Box
        role="slider"
        aria-label={label}
        aria-orientation="vertical"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pos * 100)}
        aria-valuetext={`${value}${unit ? ` ${unit}` : ''}`}
        onPointerDown={(e) => {
          if (disabled || pointerRef.current !== null) return;
          pointerRef.current = e.pointerId;
          try {
            e.currentTarget.setPointerCapture(e.pointerId);
          } catch {
            // The drag still follows the pointer while it stays over the control.
          }
          const el = e.currentTarget;
          dragRef.current = {
            startY: e.clientY,
            startX: e.clientX,
            startPos: pos,
            moved: false,
            begun: false,
            scale: el.offsetHeight > 0 ? el.getBoundingClientRect().height / el.offsetHeight : 1,
          };
          heldRef.current = e.currentTarget;
          if (canType) longPress.start();
        }}
        onPointerMove={(e) => {
          if (pointerRef.current !== e.pointerId) return;
          const d = dragRef.current;
          if (!d.moved && Math.abs(e.clientY - d.startY) < 3 && Math.abs(e.clientX - d.startX) < 3)
            return;
          if (!d.moved) longPress.cancel();
          d.moved = true;
          if (!d.begun) {
            d.begun = true;
            onBegin();
          }
          onChange(clamp01(d.startPos + (d.startY - e.clientY) / (height * (d.scale || 1))));
        }}
        onPointerUp={finish}
        onPointerCancel={finish}
        onLostPointerCapture={finish}
        sx={{
          position: 'relative',
          width: '100%',
          height,
          // Room for the cap at both ends.
          my: `${THUMB_H / 2}px`,
          touchAction: 'none',
          cursor: disabled ? 'default' : 'ns-resize',
        }}
      >
        {marks.map((m) => (
          <Box key={m.label} component="span" aria-hidden="true">
            <Box
              component="span"
              sx={{
                ...tickSx,
                bottom: `${clamp01(m.pos) * 100}%`,
                right: `calc(50% + ${RAIL_HALF + SCALE_GAP}px)`,
              }}
            />
            <Box
              component="span"
              sx={{
                ...tickSx,
                bottom: `${clamp01(m.pos) * 100}%`,
                left: `calc(50% + ${RAIL_HALF + SCALE_GAP}px)`,
              }}
            />
            <Box
              component="span"
              sx={{
                position: 'absolute',
                bottom: `${clamp01(m.pos) * 100}%`,
                right: `calc(50% + ${RAIL_HALF + SCALE_GAP + TICK_W + 1}px)`,
                width: LABEL_W,
                transform: 'translateY(50%)',
                textAlign: 'right',
                fontFamily: monoFontFamily,
                fontSize: '9px',
                lineHeight: 1,
                color: SILK,
              }}
            >
              {m.label}
            </Box>
          </Box>
        ))}
        {/* Rail */}
        <Box
          sx={{
            position: 'absolute',
            left: '50%',
            top: 0,
            bottom: 0,
            width: RAIL_W,
            ml: `${-RAIL_HALF}px`,
            borderRadius: '2px',
            bgcolor: '#3a3a3a',
            border: '1px solid #888',
            boxSizing: 'border-box',
          }}
        />
        {/* White track */}
        <Box
          sx={{
            position: 'absolute',
            left: '50%',
            bottom: 0,
            width: RAIL_W,
            ml: `${-RAIL_HALF}px`,
            height: pos * height,
            borderRadius: '2px',
            background: TRACK_GRAD,
          }}
        />
        {/* Cap: dark body with the white centre line */}
        <Box
          sx={{
            position: 'absolute',
            left: '50%',
            top: height - pos * height - THUMB_H / 2,
            width: THUMB_W,
            height: THUMB_H,
            ml: `${-THUMB_W / 2}px`,
            borderRadius: '3px',
            background: THUMB_BODY_GRAD,
            border: '1px solid rgba(0,0,0,0.55)',
            boxSizing: 'border-box',
            boxShadow:
              '0 2px 4px rgba(0,0,0,0.5), inset 0 1px 0 rgba(255,255,255,0.22), inset 0 -2px 3px rgba(0,0,0,0.42)',
            pointerEvents: 'none',
            '&::before': {
              content: '""',
              position: 'absolute',
              left: 1,
              right: 1,
              top: '50%',
              height: 2,
              transform: 'translateY(-50%)',
              bgcolor: '#ffffff',
              boxShadow: '0 0 3px rgba(255,255,255,0.6)',
            },
          }}
        />
      </Box>
    </Box>
  );
}
