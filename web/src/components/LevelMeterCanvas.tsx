import Box from '@mui/material/Box';
import { useEffect, useRef } from 'react';
import { meterSink } from '../store/remoteStore';

interface LevelMeterCanvasProps {
  active: boolean;
}

/**
 * Renders 30-60Hz level meters directly to Canvas 2D without React re-renders.
 * Clamps DPR to max 2 and pauses rAF completely when document is hidden.
 */
export function LevelMeterCanvas({ active }: LevelMeterCanvasProps) {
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
            ctx.fillStyle = '#14191c';
            ctx.fillRect(0, 0, w, h);

            const levels = meterSink.latestLevels;
            const bars = [
              { label: 'HOST L', val: levels?.[0] ?? 0, color: '#4fc3f7' },
              { label: 'HOST R', val: levels?.[1] ?? 0, color: '#4fc3f7' },
              { label: 'WAV L', val: levels?.[2] ?? 0, color: '#ffab00' },
              { label: 'WAV R', val: levels?.[3] ?? 0, color: '#ffab00' },
            ];
            const rowH = (h - 10) / bars.length;
            const labelW = 54;
            const barMaxW = Math.max(20, w - labelW - 10);

            ctx.font = '600 10px "Red Hat Mono", monospace';
            ctx.textBaseline = 'middle';

            bars.forEach((b, idx) => {
              const y = 5 + idx * rowH;
              ctx.fillStyle = '#90a4ae';
              ctx.fillText(b.label, 6, y + rowH * 0.5);

              ctx.fillStyle = '#232c31';
              ctx.fillRect(labelW, y + 2, barMaxW, rowH - 4);

              const clamped = Math.min(1, Math.max(0, b.val));
              ctx.fillStyle = clamped > 0.92 ? '#ef5350' : b.color;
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
  }, [active]);

  return (
    <Box
      sx={{
        width: '100%',
        height: 76,
        borderRadius: 1.5,
        overflow: 'hidden',
        border: '1px solid #303a40',
      }}
    >
      <canvas ref={canvasRef} style={{ width: '100%', height: '100%', display: 'block' }} />
    </Box>
  );
}
