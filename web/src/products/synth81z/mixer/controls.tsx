// The mixer's controls, after the plugin's (Synth81Z webui performanceControls.tsx): dark readout
// boxes that a vertical drag steps through (double tap: the default), white horizontal faders for
// Pan and Volume, small toggles (M / S / µTune) and menus. Sized for fingers.
//
// Every control edits a raw value: onChange(value, final) is called while dragging (the caller
// throttles) and once more with final = true when the finger lifts.
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import { alpha } from '@mui/material/styles';
import { type ReactNode, useCallback, useRef, useState } from 'react';
import { monoFontFamily } from '../../../design';
import { useDoubleTap } from '../../synth80/editor/panel';

export const READOUT_BG = 'rgba(0, 0, 0, 0.35)';
export const READOUT_BORDER = 'rgba(255, 255, 255, 0.16)';
export const GROUP_BORDER = 'rgba(255, 255, 255, 0.10)';
export const PANEL_DARK = '#1a2126';
export const TEXT = '#e0e0e0';
export const TEXT_SOFT = '#a0a0a0';
/** The plugin theme's primary (Solo), secondary (Mute) and error (over capacity) colours. */
export const RED = '#d82332';
export const AMBER = '#ffab00';
export const WARN = '#f57c00';

/** Edits sent while dragging, at most one per this many ms (the plugin's EDIT_INTERVAL_MS). */
const EDIT_INTERVAL_MS = 40;
/** A sent value is shown until the plugin's state catches up, or this long. */
const OPTIMISTIC_HOLD_MS = 1500;

/**
 * Thins out the edits sent while dragging; the final one (the finger lifting) always goes. `send`
 * need not be stable (the latest is called).
 */
export function useThrottledSend(send: (value: number) => void) {
  const last = useRef(0);
  const timer = useRef<number | null>(null);
  const queued = useRef<number | null>(null);
  const sendRef = useRef(send);
  sendRef.current = send;
  return useCallback((value: number, immediate = false) => {
    const flush = (v: number) => {
      sendRef.current(v);
      last.current = performance.now();
    };
    if (immediate || performance.now() - last.current >= EDIT_INTERVAL_MS) {
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = null;
      queued.current = null;
      flush(value);
      return;
    }
    queued.current = value;
    timer.current ??= window.setTimeout(() => {
      timer.current = null;
      if (queued.current !== null) {
        const v = queued.current;
        queued.current = null;
        flush(v);
      }
    }, EDIT_INTERVAL_MS);
  }, []);
}

/** The value to show: what was just sent, until the plugin's state has it (or a while passed). */
export function useOptimistic(host: number): [number, (value: number) => void] {
  const [pending, setPending] = useState<{ value: number; at: number } | null>(null);
  const shown =
    pending !== null && pending.value !== host && Date.now() - pending.at < OPTIMISTIC_HOLD_MS
      ? pending.value
      : host;
  const set = useCallback((value: number) => setPending({ value, at: Date.now() }), []);
  return [shown, set];
}

const capture = (e: React.PointerEvent<HTMLElement>) => {
  try {
    e.currentTarget.setPointerCapture(e.pointerId);
  } catch {
    // The drag still follows the pointer while it stays over the control.
  }
};

const readoutSx = {
  height: 30,
  boxSizing: 'border-box',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  px: 0.5,
  borderRadius: '3px',
  border: `1px solid ${READOUT_BORDER}`,
  bgcolor: READOUT_BG,
  color: TEXT,
  fontFamily: monoFontFamily,
  // The values' text (two steps under the plugin's 12 px: the boxes are narrow on a phone).
  fontSize: 10,
  lineHeight: 1,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  userSelect: 'none',
} as const;

/**
 * A number in a readout box; a vertical drag steps it (up = more), a double tap goes back to
 * `resetValue`.
 */
export function DragNumber({
  value,
  min,
  max,
  format,
  onChange,
  resetValue,
  ariaLabel,
  disabled = false,
  error = false,
  pxPerStep,
}: {
  value: number;
  min: number;
  max: number;
  format: (value: number) => string;
  onChange: (value: number, final: boolean) => void;
  resetValue?: number;
  ariaLabel: string;
  disabled?: boolean;
  error?: boolean;
  /** Drag per step; by default a wide range takes smaller steps (the whole range in ~300 px). */
  pxPerStep?: number;
}) {
  const drag = useRef<{ y: number; v0: number; v: number; moved: boolean } | null>(null);
  const per = pxPerStep ?? Math.max(3, Math.min(12, 300 / Math.max(1, max - min)));
  const doubleTap = useDoubleTap(() => {
    if (resetValue !== undefined && resetValue !== value) onChange(resetValue, true);
  });
  return (
    <Box
      role="slider"
      aria-label={ariaLabel}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={format(value)}
      onPointerDown={(e) => {
        if (disabled) return;
        e.stopPropagation();
        capture(e);
        drag.current = { y: e.clientY, v0: value, v: value, moved: false };
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (!d) return;
        const dy = d.y - e.clientY;
        if (!d.moved && Math.abs(dy) < 4) return;
        d.moved = true;
        const v = Math.max(min, Math.min(max, d.v0 + Math.trunc(dy / per)));
        if (v !== d.v) {
          d.v = v;
          onChange(v, false);
        }
      }}
      onPointerUp={() => {
        const d = drag.current;
        drag.current = null;
        if (!d) return;
        if (d.moved) onChange(d.v, true);
        else doubleTap();
      }}
      onPointerCancel={() => {
        const d = drag.current;
        drag.current = null;
        if (d?.moved) onChange(d.v, true);
      }}
      sx={{
        ...readoutSx,
        touchAction: 'none',
        cursor: disabled ? 'default' : 'ns-resize',
        opacity: disabled ? 0.45 : 1,
        ...(error && { color: WARN, borderColor: alpha(WARN, 0.7) }),
      }}
    >
      {format(value)}
    </Box>
  );
}

const FADER_TRACK = 'linear-gradient(180deg, #ffffff 0%, #e0e0e0 50%, #b8b8b8 100%)';
const FADER_CAP = 'linear-gradient(180deg, #5e5e5e 0%, #494949 45%, #3a3a3a 70%, #2e2e2e 100%)';

/**
 * A horizontal fader with its readout (the plugin's HorizontalFader): a horizontal drag anywhere on
 * it moves the value by the drag (no jump), a double tap goes back to `resetValue`.
 */
export function HFader({
  value,
  min,
  max,
  bipolar = false,
  format,
  onChange,
  resetValue,
  ariaLabel,
  disabled = false,
  readoutWidth = 38,
}: {
  value: number;
  min: number;
  max: number;
  bipolar?: boolean;
  format: (value: number) => string;
  onChange: (value: number, final: boolean) => void;
  resetValue?: number;
  ariaLabel: string;
  disabled?: boolean;
  readoutWidth?: number;
}) {
  const track = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{ x: number; v0: number; v: number; w: number; moved: boolean } | null>(null);
  const doubleTap = useDoubleTap(() => {
    if (resetValue !== undefined && resetValue !== value) onChange(resetValue, true);
  });
  const span = max - min;
  const norm = span > 0 ? (Math.max(min, Math.min(max, value)) - min) / span : 0;
  const center = bipolar ? 0.5 : 0;
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0, width: '100%' }}>
      <Box
        ref={track}
        role="slider"
        aria-label={ariaLabel}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={format(value)}
        onPointerDown={(e) => {
          if (disabled) return;
          e.stopPropagation();
          capture(e);
          const w = track.current?.getBoundingClientRect().width ?? 100;
          drag.current = { x: e.clientX, v0: value, v: value, w, moved: false };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const dx = e.clientX - d.x;
          if (!d.moved && Math.abs(dx) < 3) return;
          d.moved = true;
          const v = Math.max(
            min,
            Math.min(max, Math.round(d.v0 + (dx / Math.max(20, d.w)) * span)),
          );
          if (v !== d.v) {
            d.v = v;
            onChange(v, false);
          }
        }}
        onPointerUp={() => {
          const d = drag.current;
          drag.current = null;
          if (!d) return;
          if (d.moved) onChange(d.v, true);
          else doubleTap();
        }}
        onPointerCancel={() => {
          const d = drag.current;
          drag.current = null;
          if (d?.moved) onChange(d.v, true);
        }}
        sx={{
          flex: 1,
          minWidth: 0,
          height: 30,
          position: 'relative',
          touchAction: 'none',
          cursor: disabled ? 'default' : 'ew-resize',
          opacity: disabled ? 0.45 : 1,
        }}
      >
        {/* The rail (white), the fill from the start (or the centre) to the cap. */}
        <Box
          sx={{
            position: 'absolute',
            left: 7,
            right: 7,
            top: '50%',
            height: 6,
            mt: '-3px',
            borderRadius: '3px',
            background: bipolar ? 'rgba(255,255,255,0.18)' : FADER_TRACK,
            opacity: bipolar ? 1 : 0.35,
          }}
        />
        <Box sx={{ position: 'absolute', left: 7, right: 7, top: '50%', height: 6, mt: '-3px' }}>
          <Box
            sx={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              borderRadius: '3px',
              background: FADER_TRACK,
            }}
            style={{
              left: `${Math.min(norm, center) * 100}%`,
              width: `${Math.abs(norm - center) * 100}%`,
            }}
          />
          {bipolar && (
            <Box
              sx={{
                position: 'absolute',
                left: '50%',
                top: -5,
                bottom: -5,
                width: 2,
                ml: '-1px',
                bgcolor: 'rgba(255,255,255,0.38)',
              }}
            />
          )}
          {/* The cap: the vertical faders' dark grey box, its line across. */}
          <Box
            sx={{
              position: 'absolute',
              top: '50%',
              width: 14,
              height: 22,
              ml: '-7px',
              mt: '-11px',
              borderRadius: '3px',
              background: FADER_CAP,
              boxShadow: '0 1px 2px rgba(0,0,0,0.6), inset 0 1px 0 rgba(255,255,255,0.18)',
              '&::after': {
                content: '""',
                position: 'absolute',
                left: '50%',
                top: 3,
                bottom: 3,
                width: 2,
                ml: '-1px',
                bgcolor: '#d9dfe4',
              },
            }}
            style={{ left: `${norm * 100}%` }}
          />
        </Box>
      </Box>
      <Box sx={{ ...readoutSx, width: readoutWidth, flexShrink: 0, fontSize: 9 }}>
        {format(value)}
      </Box>
    </Box>
  );
}

/** A small toggle (M / S / µTune / Retrigger), lit in `color` while on. */
export function Toggle({
  on,
  label,
  color,
  onClick,
  ariaLabel,
  disabled = false,
  width,
  height,
}: {
  on: boolean;
  label: ReactNode;
  color: string;
  onClick: () => void;
  ariaLabel: string;
  disabled?: boolean;
  width?: number | string;
  height?: number;
}) {
  return (
    <ButtonBase
      disableRipple
      aria-pressed={on}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={onClick}
      sx={{
        ...readoutSx,
        width,
        ...(height !== undefined && { height }),
        flex: width === undefined ? 1 : undefined,
        fontFamily: 'inherit',
        fontWeight: 700,
        fontSize: 11,
        color: on ? PANEL_DARK : TEXT_SOFT,
        bgcolor: on ? color : READOUT_BG,
        borderColor: on ? color : READOUT_BORDER,
        '&.Mui-disabled': { opacity: 0.45 },
      }}
    >
      {label}
    </ButtonBase>
  );
}

/** A readout box that opens a menu of choices. */
export function MenuSelect({
  value,
  options,
  onSelect,
  ariaLabel,
  disabled = false,
  width,
}: {
  value: number;
  options: readonly { value: number; label: string }[];
  onSelect: (value: number) => void;
  ariaLabel: string;
  disabled?: boolean;
  width?: number | string;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const label = options.find((o) => o.value === value)?.label ?? '—';
  return (
    <>
      <ButtonBase
        disableRipple
        aria-label={`${ariaLabel}: ${label}`}
        aria-haspopup="menu"
        disabled={disabled}
        onClick={(e) => setAnchor(e.currentTarget)}
        sx={{
          ...readoutSx,
          width,
          minWidth: 0,
          justifyContent: 'space-between',
          gap: 0.5,
          fontFamily: 'inherit',
          '&.Mui-disabled': { opacity: 0.45 },
        }}
      >
        <Box component="span" sx={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {label}
        </Box>
        <Box component="span" sx={{ fontSize: 9, color: TEXT_SOFT }}>
          ▼
        </Box>
      </ButtonBase>
      <Menu
        anchorEl={anchor}
        open={anchor !== null}
        onClose={() => setAnchor(null)}
        slotProps={{ paper: { sx: { bgcolor: '#2a2a2a', maxHeight: '70dvh' } } }}
      >
        {options.map((o) => (
          <MenuItem
            key={o.value}
            selected={o.value === value}
            onClick={() => {
              setAnchor(null);
              if (o.value !== value) onSelect(o.value);
            }}
            sx={{ fontSize: 13, minHeight: 40 }}
          >
            {o.label}
          </MenuItem>
        ))}
      </Menu>
    </>
  );
}

/** A row of exclusive choices (the plugin's two- and four-way switches). */
export function Segmented({
  value,
  labels,
  onSelect,
  ariaLabel,
  disabled = false,
  color = RED,
}: {
  value: number;
  labels: readonly string[];
  onSelect: (value: number) => void;
  ariaLabel: string;
  disabled?: boolean;
  color?: string;
}) {
  return (
    <Box role="radiogroup" aria-label={ariaLabel} sx={{ display: 'flex', minWidth: 0 }}>
      {labels.map((label, i) => {
        const on = i === value;
        return (
          <ButtonBase
            key={label}
            disableRipple
            role="radio"
            aria-checked={on}
            disabled={disabled}
            onClick={() => {
              if (!on) onSelect(i);
            }}
            sx={{
              ...readoutSx,
              flex: 1,
              minWidth: 0,
              px: 1,
              fontFamily: 'inherit',
              fontSize: 12,
              fontWeight: on ? 700 : 500,
              color: on ? PANEL_DARK : TEXT_SOFT,
              bgcolor: on ? color : READOUT_BG,
              borderColor: on ? color : READOUT_BORDER,
              ml: i === 0 ? 0 : '-1px',
              borderRadius:
                labels.length === 1
                  ? '8px'
                  : i === 0
                    ? '8px 0 0 8px'
                    : i === labels.length - 1
                      ? '0 8px 8px 0'
                      : 0,
              '&.Mui-disabled': { opacity: 0.45 },
            }}
          >
            {label}
          </ButtonBase>
        );
      })}
    </Box>
  );
}
