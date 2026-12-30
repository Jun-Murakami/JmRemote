import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useEffect, useRef } from 'react';
import { zeroControlColors } from '../../design';
import { type MeterScale, meterUnit } from './meterScale';
import { subscribeMeterFrames } from './meterTicker';
import type { MeterReader } from './useMeterHold';

/** Sizes a canvas for the device pixel ratio (max 2) and returns a context in CSS pixels. */
export function setupMeterCanvas(
  canvas: HTMLCanvasElement,
  cssWidth: number,
  cssHeight: number,
): CanvasRenderingContext2D | null {
  const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
  const w = Math.round(cssWidth * dpr);
  const h = Math.round(cssHeight * dpr);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

/** A 1 device-pixel line exactly on a pixel row. */
export function crispY(y: number): number {
  const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
  return Math.round(y * dpr) / dpr + 0.5 / dpr;
}

/** Colours of a meter bar; the Zero series' own unless a product passes its own. */
export interface MeterBarColors {
  background: string;
  low: string;
  warn: string;
  clip: string;
  tick: string;
  border: string;
}

const ZERO_METER_COLORS: MeterBarColors = {
  background: zeroControlColors.meterBackground,
  low: zeroControlColors.meterLow,
  warn: zeroControlColors.meterWarn,
  clip: zeroControlColors.meterClip,
  tick: zeroControlColors.meterTick,
  border: zeroControlColors.meterBackground,
};

/** Where a bar's colour turns: cyan up to the first height, yellow at the second, red at the top. */
export type MeterBarStops = readonly [lowEnd: number, warn: number];
const DEFAULT_STOPS: MeterBarStops = [0.6, 0.8];

interface ZeroMeterBarProps {
  /** Reads this bar's value in dB from the latest level frame. Keep it stable (module level or useCallback). */
  read: MeterReader;
  scale: MeterScale;
  /** dB values that get a short tick line on the left of the bar. */
  marks: readonly number[];
  width: number;
  height: number;
  /** Small caption under the bar ("L", "R", "LKFS"). */
  label?: string;
  /** Keep it stable (module level). */
  stops?: MeterBarStops;
  /** Another product's meter colours (Synth-80). Keep it stable (module level). */
  colors?: MeterBarColors;
}

/**
 * One vertical level bar of the Zero series VUMeter: #333 well, gradient from cyan (bottom) over
 * yellow to red (top), short #666 ticks. Drawn straight to a canvas from the shared meter loop, so
 * level changes never re-render React.
 */
export function ZeroMeterBar({
  read,
  scale,
  marks,
  width,
  height,
  label,
  stops = DEFAULT_STOPS,
  colors = ZERO_METER_COLORS,
}: ZeroMeterBarProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const readRef = useRef(read);
  readRef.current = read;

  // One justified effect: draws imperatively on the shared rAF meter loop (external system).
  useEffect(() => {
    let lastDrawn = Number.NaN;
    let sized = false;
    // The bar's gradient depends on the size only: made once per effect, not per frame.
    let gradient: CanvasGradient | null = null;
    const draw = (db: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = setupMeterCanvas(canvas, width, height);
      if (!ctx) return;
      sized = true;
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = colors.background;
      ctx.fillRect(0, 0, width, height);

      if (!gradient) {
        gradient = ctx.createLinearGradient(0, height, 0, 0);
        gradient.addColorStop(0, colors.low);
        gradient.addColorStop(stops[0], colors.low);
        gradient.addColorStop(stops[1], colors.warn);
        gradient.addColorStop(1, colors.clip);
      }
      const top = height - meterUnit(scale, db) * height;
      ctx.fillStyle = gradient;
      ctx.fillRect(0, top, width, height - top);

      ctx.strokeStyle = colors.tick;
      ctx.lineWidth = 0.5;
      for (const markDb of marks) {
        const y = crispY(height - meterUnit(scale, markDb) * height);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width * 0.25, y);
        ctx.stroke();
      }
    };
    draw(scale.minDb);
    lastDrawn = scale.minDb;
    return subscribeMeterFrames((levels) => {
      const db = Math.max(scale.minDb, Math.min(scale.maxDb, readRef.current(levels)));
      // Redraw only when the bar moves by at least ~0.05 dB.
      if (sized && Math.abs(db - lastDrawn) < 0.05) return;
      lastDrawn = db;
      draw(db);
    });
  }, [scale, marks, width, height, stops, colors]);

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 0.5 }}>
      <canvas
        ref={canvasRef}
        style={{
          width,
          height,
          borderRadius: 2,
          border: `1px solid ${colors.border}`,
        }}
      />
      {label !== undefined && (
        <Typography
          variant="caption"
          sx={{ fontSize: '9px', lineHeight: 1, color: 'text.secondary', fontWeight: 500 }}
        >
          {label}
        </Typography>
      )}
    </Box>
  );
}
