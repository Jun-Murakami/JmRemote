import Box from '@mui/material/Box';
import { useEffect, useRef } from 'react';
import { monoFontFamily, zeroColors } from '../../design';
import { meterSink } from '../store/remoteStore';
import { insetSurface, insetTrackBorder, meterClip, meterTrack } from './surfaces';

/** One horizontal bar: `index` picks the value out of the FrameType 1 levels. */
export interface MeterBar {
  label: string;
  index: number;
  color: string;
}

interface LevelMeterCanvasProps {
  active: boolean;
  /** Pass a constant (module-level) array: a new array restarts the draw loop. */
  bars: readonly MeterBar[];
  height?: number;
}

/**
 * Renders 30-60Hz level meters (values 0..1) directly to Canvas 2D without React re-renders.
 * Clamps DPR to max 2 and pauses rAF completely when document is hidden.
 */
export function LevelMeterCanvas({ active, bars, height = 76 }: LevelMeterCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  // One justified effect: drives imperative Canvas 2D rAF loop synced to document visibility.
  useEffect(() => {
    if (!active) return;
    let rafId: number | null = null;

    const draw = () => {
      if (document.hidden) {
        rafId = null;
        return;
      }
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const w = canvas.clientWidth;
        const h = canvas.clientHeight;
        if (w > 0 && h > 0) {
          if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
            canvas.width = Math.round(w * dpr);
            canvas.height = Math.round(h * dpr);
          }
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.save();
            ctx.scale(dpr, dpr);
            ctx.fillStyle = insetSurface;
            ctx.fillRect(0, 0, w, h);

            const levels = meterSink.latestLevels;
            const rowH = (h - 10) / Math.max(1, bars.length);
            const labelW = 54;
            const barMaxW = Math.max(20, w - labelW - 10);

            ctx.font = `600 10px ${monoFontFamily}`;
            ctx.textBaseline = 'middle';

            bars.forEach((b, idx) => {
              const y = 5 + idx * rowH;
              ctx.fillStyle = zeroColors.textSecondary;
              ctx.fillText(b.label, 6, y + rowH * 0.5);

              ctx.fillStyle = meterTrack;
              ctx.fillRect(labelW, y + 2, barMaxW, rowH - 4);

              const value = levels?.[b.index] ?? 0;
              const clamped = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
              ctx.fillStyle = clamped > 0.92 ? meterClip : b.color;
              ctx.fillRect(labelW, y + 2, barMaxW * clamped, rowH - 4);
            });
            ctx.restore();
          }
        }
      }
      rafId = window.requestAnimationFrame(draw);
    };

    const start = () => {
      if (rafId === null && !document.hidden) {
        rafId = window.requestAnimationFrame(draw);
      }
    };
    const onVis = () => {
      if (!document.hidden) start();
    };
    document.addEventListener('visibilitychange', onVis);
    start();

    return () => {
      document.removeEventListener('visibilitychange', onVis);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
  }, [active, bars]);

  return (
    <Box
      sx={{
        width: '100%',
        height,
        borderRadius: 1.5,
        overflow: 'hidden',
        border: `1px solid ${insetTrackBorder}`,
      }}
    >
      <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />
    </Box>
  );
}
