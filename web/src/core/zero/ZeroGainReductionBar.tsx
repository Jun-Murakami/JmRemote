import Box from '@mui/material/Box';
import { useEffect, useRef } from 'react';
import { zeroControlColors } from '../../design';
import { subscribeMeterFrames } from './meterTicker';
import type { MeterReader } from './useMeterHold';
import { crispY, setupMeterCanvas } from './ZeroMeterBar';

/** Gain reduction shown by the Zero series GR meters: 0 dB at the top, this much at the bottom. */
export const GR_METER_MAX_DB = 30;
const GR_TICKS = [3, 6, 9, 12, 18, 24] as const;

/** Gain reduction (dB, 0 or more) → 0..1 of the bar height, linear as in the plugins. */
export function grUnit(grDb: number): number {
  if (!Number.isFinite(grDb)) return 0;
  return Math.max(0, Math.min(1, grDb / GR_METER_MAX_DB));
}

interface ZeroGainReductionBarProps {
  /** Reads the gain reduction in dB (0 or more) from the latest level frame. Keep it stable. */
  read: MeterReader;
  width: number;
  height: number;
  /** Thin bar beside a waveform: short unlabeled ticks instead of "-3", "-6", ... */
  compact?: boolean;
}

/**
 * The Zero series gain reduction meter (ZeroLimit / ZeroComp VUMeter GainReductionMeterBar): a
 * #333 well with a bar growing down from the top, amber to red, and the -3 .. -24 dB marks.
 * Drawn on the shared meter loop, so changes never re-render React.
 */
export function ZeroGainReductionBar({
  read,
  width,
  height,
  compact = false,
}: ZeroGainReductionBarProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const readRef = useRef(read);
  readRef.current = read;

  // One justified effect: draws imperatively on the shared rAF meter loop (external system).
  useEffect(() => {
    let lastDrawn = Number.NaN;
    // The marks (and their labels, measured text) do not move: drawn once into an image of the
    // bar's size, then copied over each frame's bar. The bar's gradient is also made once.
    let marks: HTMLCanvasElement | null = null;
    let gradient: CanvasGradient | null = null;
    const drawMarks = (ctx: CanvasRenderingContext2D) => {
      if (compact) {
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 0.5;
        ctx.beginPath();
        for (const db of GR_TICKS) {
          const y = crispY(grUnit(db) * height);
          ctx.moveTo(0, y);
          ctx.lineTo(width * 0.35, y);
        }
        ctx.stroke();
        return;
      }
      const tick = 'rgba(255,255,255,0.28)';
      ctx.font = '9px sans-serif';
      ctx.fillStyle = tick;
      ctx.strokeStyle = tick;
      ctx.lineWidth = 1;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const centre = width / 2;
      for (const db of GR_TICKS) {
        const y = grUnit(db) * height;
        const text = `-${db}`;
        const halfGap = Math.ceil(ctx.measureText(text).width) / 2 + 3;
        const yc = crispY(y);
        ctx.beginPath();
        ctx.moveTo(0, yc);
        ctx.lineTo(centre - halfGap, yc);
        ctx.moveTo(centre + halfGap, yc);
        ctx.lineTo(width, yc);
        ctx.stroke();
        ctx.fillText(text, centre, y);
      }
    };
    const draw = (grDb: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = setupMeterCanvas(canvas, width, height);
      if (!ctx) return;
      if (!marks || marks.width !== canvas.width || marks.height !== canvas.height) {
        marks = document.createElement('canvas');
        marks.width = canvas.width;
        marks.height = canvas.height;
        const mctx = marks.getContext('2d');
        if (mctx) {
          mctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
          drawMarks(mctx);
        }
      }
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = zeroControlColors.meterBackground;
      ctx.fillRect(0, 0, width, height);

      if (!gradient) {
        gradient = ctx.createLinearGradient(0, 0, 0, height);
        gradient.addColorStop(0, '#ffab00');
        gradient.addColorStop(1, '#ff5252');
      }
      ctx.fillStyle = gradient;
      ctx.fillRect(0, 0, width, grUnit(grDb) * height);
      ctx.drawImage(marks, 0, 0, width, height);
    };
    draw(0);
    lastDrawn = 0;
    return subscribeMeterFrames((levels) => {
      const gr = Math.max(0, Math.min(GR_METER_MAX_DB, readRef.current(levels)));
      if (Math.abs(gr - lastDrawn) < 0.05) return;
      lastDrawn = gr;
      draw(gr);
    });
  }, [width, height, compact]);

  return (
    <Box
      component="canvas"
      ref={canvasRef}
      sx={{
        width,
        height,
        display: 'block',
        borderRadius: '2px',
        border: `1px solid ${zeroControlColors.meterBackground}`,
      }}
    />
  );
}
