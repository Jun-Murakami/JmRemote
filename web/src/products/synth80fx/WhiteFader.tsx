import Box from '@mui/material/Box';
import { useRef, useState } from 'react';
import { monoFontFamily } from '../../design';

// Synth-80's white master fader (webui/src/components/ParamFader.tsx, color="white"): a grey rail
// with a white track, the dark fader cap with a white centre line, ticks on both sides of the rail
// with the dB labels on the left, "VOLUME" above and the value with its unit below. Sized up a
// little for a finger. Relative drag (a touch never makes the value jump), double tap for the
// default, tap the value to type one.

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
  const [editing, setEditing] = useState<string | null>(null);
  const pos = clamp01(position);

  const finish = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pointerRef.current !== e.pointerId) return;
    pointerRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId))
      e.currentTarget.releasePointerCapture(e.pointerId);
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
          lineHeight: 1.1,
          mb: 0.5,
        }}
      >
        {label}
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
          e.currentTarget.setPointerCapture(e.pointerId);
          const el = e.currentTarget;
          dragRef.current = {
            startY: e.clientY,
            startX: e.clientX,
            startPos: pos,
            moved: false,
            begun: false,
            scale: el.offsetHeight > 0 ? el.getBoundingClientRect().height / el.offsetHeight : 1,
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
      <Box
        component="input"
        type="text"
        aria-label={`${label} value`}
        readOnly={!parseValue || disabled}
        value={editing ?? (unit ? `${value} ${unit}` : value)}
        onFocus={(e: React.FocusEvent<HTMLInputElement>) => {
          if (!parseValue || disabled) return;
          setEditing(value);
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
          mt: 0.5,
          width: COLUMN_W,
          height: 18,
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
          outline: 'none',
          '&:focus': { bgcolor: 'rgba(0,0,0,0.45)', borderColor: 'rgba(255,255,255,0.4)' },
        }}
      />
    </Box>
  );
}
