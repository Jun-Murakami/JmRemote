import Box from '@mui/material/Box';
import { useEffect, useRef } from 'react';
import { type MeterScale, meterUnit } from './meterScale';
import { subscribeLevelFrames, subscribeMeterFrames } from './meterTicker';
import { appendFrameSlices, type WaveformFields, WaveformRing } from './waveformRing';
import { setupMeterCanvas } from './ZeroMeterBar';

// The Zero series waveform display (ZeroLimit WaveformView, a Pro-L style oscilloscope): the input
// peak envelope scrolling right to left (now at the right edge), the part above the threshold in
// grey, and the gain reduction drawn down from the threshold line in red. The plugin sends about
// 200 slices a second, several per level frame (WaveformFields); every frame is appended, the
// canvas is redrawn on the shared animation loop when something changed.

/** ZeroLimit's scale: 0 dB at the top, -30 dB at the bottom, linear. */
export const WAVEFORM_SCALE: MeterScale = { minDb: -30, maxDb: 0, midDb: -15 };
const DEFAULT_GRID_DB: readonly number[] = [-3, -6, -9, -12, -18, -24];
const DEFAULT_LABELS_DB: readonly number[] = [0, -3, -6, -9, -12, -18, -24, -30];

function linToDb(lin: number, floorDb: number): number {
  return lin <= 1e-6 ? floorDb : 20 * Math.log10(lin);
}

/** Envelope gradients of the plugin: strong at the top, fading towards the bottom. */
function verticalFade(
  ctx: CanvasRenderingContext2D,
  y0: number,
  y1: number,
  rgb: string,
  alphas: readonly number[],
): CanvasGradient {
  const g = ctx.createLinearGradient(0, y0, 0, y1);
  const stops = [0, 0.35, 0.7, 0.92, 1];
  stops.forEach((s, i) => {
    g.addColorStop(s, `rgba(${rgb},${alphas[i]})`);
  });
  return g;
}

interface ZeroWaveformViewProps {
  width: number;
  height: number;
  /** Threshold in dB (the dashed line; gain reduction hangs from it). */
  thresholdDb: number;
  /** Where the slices are in the level frames; null = nothing to draw (no meter layout yet). */
  fields: WaveformFields | null;
  /** Slices per second the plugin sends (ZeroLimit: about 200). */
  sliceHz?: number;
  /** Seconds of history across the width (ZeroLimit: 7). */
  seconds?: number;
  scale?: MeterScale;
  /** dB of the faint horizontal grid lines. */
  gridDb?: readonly number[];
  /** dB labelled inside the right edge. */
  labelsDb?: readonly number[];
}

export function ZeroWaveformView({
  width,
  height,
  thresholdDb,
  fields,
  sliceHz = 200,
  seconds = 7,
  scale = WAVEFORM_SCALE,
  gridDb = DEFAULT_GRID_DB,
  labelsDb = DEFAULT_LABELS_DB,
}: ZeroWaveformViewProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ringRef = useRef<WaveformRing | null>(null);
  const dirtyRef = useRef(true);
  const thresholdRef = useRef(thresholdDb);
  // Latest props for the frame callbacks (written in an effect, never during render).
  useEffect(() => {
    thresholdRef.current = thresholdDb;
    dirtyRef.current = true;
  }, [thresholdDb]);

  const length = Math.max(16, Math.round(sliceHz * seconds));

  // One justified effect: collects slices from every level frame (external stream).
  useEffect(() => {
    const ring = new WaveformRing(length);
    ringRef.current = ring;
    dirtyRef.current = true;
    if (!fields) return;
    return subscribeLevelFrames((levels) => {
      if (appendFrameSlices(ring, levels, fields) > 0) dirtyRef.current = true;
    });
  }, [length, fields]);

  // One justified effect: redraws on the shared animation loop when something changed.
  useEffect(() => {
    dirtyRef.current = true;
    const unit = (db: number) => meterUnit(scale, db);
    const yOf = (db: number) => height - unit(db) * height;
    const draw = () => {
      const canvas = canvasRef.current;
      const ring = ringRef.current;
      if (!canvas || !ring) return;
      const ctx = setupMeterCanvas(canvas, width, height);
      if (!ctx) return;
      const threshold = thresholdRef.current;
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = '#1a1a1a';
      ctx.fillRect(0, 0, width, height);

      ctx.strokeStyle = 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1;
      for (const db of gridDb) {
        const y = Math.round(yOf(db)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }

      // One column per CSS pixel: the loudest slice and the deepest reduction in it (the plugin
      //  draws every slice; on a phone several slices share a pixel).
      const columns = Math.max(1, Math.floor(width));
      const peakY = new Float32Array(columns);
      const grDb = new Float32Array(columns);
      const perColumn = ring.length / columns;
      for (let c = 0; c < columns; c++) {
        const from = Math.floor(c * perColumn);
        const to = Math.max(from + 1, Math.floor((c + 1) * perColumn));
        let peak = 0;
        let gr = 0;
        for (let i = from; i < to && i < ring.length; i++) {
          peak = Math.max(peak, ring.peakAt(i));
          gr = Math.max(gr, ring.grDbAt(i));
        }
        peakY[c] = yOf(linToDb(peak, scale.minDb));
        grDb[c] = gr;
      }
      const xOf = (c: number) => (c * width) / columns;
      const envelope = () => {
        ctx.beginPath();
        ctx.moveTo(0, height);
        for (let c = 0; c < columns; c++) ctx.lineTo(xOf(c), peakY[c]);
        ctx.lineTo(width, peakY[columns - 1]);
        ctx.lineTo(width, height);
        ctx.closePath();
      };

      ctx.fillStyle = verticalFade(ctx, 0, height, '79,195,247', [1, 0.85, 0.5, 0.1, 0.02]);
      envelope();
      ctx.fill();

      const yThreshold = yOf(threshold);
      if (yThreshold > 0) {
        // Above the threshold: what the limiter takes away, in grey.
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, width, yThreshold);
        ctx.clip();
        ctx.fillStyle = verticalFade(ctx, 0, height, '160,160,160', [1, 0.85, 0.5, 0.1, 0.02]);
        envelope();
        ctx.fill();
        ctx.restore();
      }
      if (yThreshold < height) {
        // Gain reduction hanging down from the threshold line.
        ctx.fillStyle = verticalFade(
          ctx,
          yThreshold,
          height,
          '255,82,82',
          [0.75, 0.6, 0.35, 0.07, 0.02],
        );
        ctx.beginPath();
        ctx.moveTo(0, yThreshold);
        for (let c = 0; c < columns; c++) {
          const y = grDb[c] <= 0.01 ? yThreshold : yOf(Math.max(scale.minDb, threshold - grDb[c]));
          ctx.lineTo(xOf(c), y);
        }
        ctx.lineTo(width, yThreshold);
        ctx.closePath();
        ctx.fill();
      }

      // dB labels inside the right edge, outlined so they read over the envelope.
      ctx.save();
      ctx.font = '9px sans-serif';
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = 'rgba(37,37,37,0.5)';
      ctx.fillStyle = '#ffffff';
      for (const db of labelsDb) {
        const label = String(db);
        const y = Math.max(6, Math.min(height - 6, yOf(db)));
        ctx.shadowColor = 'rgba(37,37,37,0.75)';
        ctx.shadowBlur = 3;
        ctx.shadowOffsetY = 1;
        ctx.strokeText(label, width - 3, y);
        ctx.shadowColor = 'rgba(0,0,0,0)';
        ctx.fillText(label, width - 3, y);
      }
      ctx.restore();

      if (threshold < 0) {
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 3]);
        const y = Math.round(yThreshold) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    };
    draw();
    dirtyRef.current = false;
    return subscribeMeterFrames(() => {
      if (!dirtyRef.current) return;
      dirtyRef.current = false;
      draw();
    });
  }, [width, height, scale, gridDb, labelsDb]);

  return (
    <Box
      component="canvas"
      ref={canvasRef}
      sx={{ width, height, display: 'block', borderRadius: '2px', border: '1px solid #333' }}
    />
  );
}
