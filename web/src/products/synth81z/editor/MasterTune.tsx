// MASTER TUNE in the LCD (the plugin's MasterTuneRow): a horizontal slider with the value beside
// it, -64..+63 (the TX81Z's SYS TUNE). A finger moves it from its thumb, so a pass over the LCD
// never changes it; a double tap returns it to 0; tapping the value or holding the thumb opens the
// value box.
import Box from '@mui/material/Box';
import { useRef } from 'react';
import { useActiveInstance, useLongPress, useParam } from '../../../core';
import { monoFontFamily } from '../../../design';
import { useDoubleTap, useParamEntry } from '../../synth80/editor/panel';
import { LCD_FILL, LCD_INK } from '../../synth80fx/lcd';
import { GLOBAL } from '../params';

const TRACK_W = 104;
const THUMB_W = 10;
const GRIP = 36;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function MasterTune() {
  const { missing } = useActiveInstance();
  const control = useParam(GLOBAL.MASTER_TUNE);
  const p = control.param;
  const value = p?.value ?? 0.5;
  const disabled = missing || p === undefined;
  const track = useRef<HTMLDivElement | null>(null);
  const drag = useRef<{
    x0: number;
    v0: number;
    w: number;
    moved: boolean;
    el: HTMLElement;
  } | null>(null);
  const doubleTap = useDoubleTap(() => {
    if (p) control.commit(p.defaultNorm);
  });
  const openEntry = useParamEntry(control, 'Master Tune', { signed: true, hint: '-64..+63' });
  const longPress = useLongPress(() => {
    const d = drag.current;
    if (!d || d.moved) return;
    drag.current = null;
    control.end();
    openEntry(d.el);
  });

  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || !track.current) return;
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // The drag still follows the pointer while it stays over the thumb.
    }
    // On-screen width: the panel may be scaled to fit a tablet.
    const w = Math.max(1, track.current.getBoundingClientRect().width - THUMB_W);
    drag.current = { x0: e.clientX, v0: value, w, moved: false, el: e.currentTarget };
    control.begin();
    longPress.start();
  };
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x0;
    if (!d.moved && Math.abs(dx) < 2) return;
    if (!d.moved) longPress.cancel();
    d.moved = true;
    control.set(clamp01(d.v0 + dx / d.w));
  };
  const up = () => {
    if (longPress.consumeFired()) return;
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    control.end();
    if (!d.moved) doubleTap();
  };

  const x = clamp01(value) * (TRACK_W - THUMB_W);
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 0.75 }}>
      <Box sx={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', color: LCD_INK }}>
        MASTER TUNE
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, opacity: p ? 1 : 0.4 }}>
        <Box ref={track} sx={{ position: 'relative', width: TRACK_W, height: 18 }}>
          <Box
            sx={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: '50%',
              height: 4,
              mt: '-2px',
              borderRadius: 2,
              bgcolor: 'rgba(26,36,43,0.25)',
              boxShadow: 'inset 0 1px 1px rgba(0,0,0,0.3)',
            }}
          />
          <Box
            sx={{
              position: 'absolute',
              left: '50%',
              top: 2,
              bottom: 2,
              width: '1px',
              bgcolor: 'rgba(26,36,43,0.45)',
            }}
          />
          <div
            role="slider"
            tabIndex={-1}
            aria-label="Master tune"
            aria-valuemin={0}
            aria-valuemax={1}
            aria-valuenow={value}
            aria-valuetext={p?.displayText}
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            style={{
              position: 'absolute',
              left: x + THUMB_W / 2 - GRIP / 2,
              top: 9 - GRIP / 2,
              width: GRIP,
              height: GRIP,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              touchAction: 'none',
              cursor: disabled ? 'default' : 'ew-resize',
            }}
          >
            <div
              style={{
                width: THUMB_W,
                height: 16,
                borderRadius: 2,
                background: LCD_FILL,
                border: `1px solid ${LCD_INK}`,
              }}
            />
          </div>
        </Box>
        <Box
          component="button"
          type="button"
          aria-label="Master tune value"
          disabled={disabled}
          onClick={(e: React.MouseEvent<HTMLElement>) => openEntry(e.currentTarget)}
          sx={{
            minWidth: 34,
            height: 20,
            px: 0.5,
            m: 0,
            borderRadius: '4px',
            border: `1px solid ${LCD_INK}`,
            bgcolor: 'transparent',
            fontFamily: monoFontFamily,
            fontSize: 11,
            fontWeight: 600,
            color: LCD_INK,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: disabled ? 'default' : 'pointer',
            touchAction: 'manipulation',
          }}
        >
          {p?.displayText ?? '0'}
        </Box>
      </Box>
    </Box>
  );
}
