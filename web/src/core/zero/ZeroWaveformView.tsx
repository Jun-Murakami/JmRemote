import Box from '@mui/material/Box';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { type MeterScale, meterUnit } from './meterScale';
import { subscribeLevelFrames, subscribeMeterFrames } from './meterTicker';
import { appendFrameSlices, type WaveformFields, WaveformRing } from './waveformRing';
import { setupMeterCanvas } from './ZeroMeterBar';

// The Zero series waveform display (ZeroLimit WaveformView, a Pro-L style oscilloscope): the input
// peak envelope scrolling right to left (now at the right edge), the part above the threshold in
// grey, and the gain reduction drawn down from the threshold line in red. The plugin sends about
// 200 slices a second, several per level frame (WaveformFields); every frame is appended.
//
// Three stacked canvases, each redrawn only for what changes it:
//  - base: the background and the grid lines. Size only.
//  - wave: the envelope, the grey part above the threshold and the gain reduction (a gate: the
//    `gate` prop). On the shared
//    animation loop when new slices arrived (or the threshold moved). Its gradients are made once
//    per size (the red one per threshold) and the envelope path once per frame for both fills.
//  - overlay: the dB labels (outlined with a blurred shadow, the costly part) and the dashed
//    threshold line. Size and threshold only.
// The box is `contain: strict`: the 30 Hz redraws stay inside it.

/** ZeroLimit's scale: 0 dB at the top, -30 dB at the bottom, linear. */
export const WAVEFORM_SCALE: MeterScale = { minDb: -30, maxDb: 0, midDb: -15 };
const DEFAULT_GRID_DB: readonly number[] = [-3, -6, -9, -12, -18, -24];
const DEFAULT_LABELS_DB: readonly number[] = [0, -3, -6, -9, -12, -18, -24, -30];
const BACKGROUND = '#1a1a1a';
const FADE_STOPS = [0, 0.35, 0.7, 0.92, 1] as const;
/** A gate: the part that was turned down, and the line of the reduction (the GR meter's orange). */
const GATE_REDUCED = '#5c5c5c';
const GATE_LINE = '#ffab00';
const GATE_LINE_WIDTH = 1.5;
/** Less reduction than this is none. */
const GR_EPSILON_DB = 0.01;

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
  FADE_STOPS.forEach((s, i) => {
    g.addColorStop(s, `rgba(${rgb},${alphas[i]})`);
  });
  return g;
}

/** A gate's cyan: still visible near the bottom, where the quiet sounds it passes are. */
function gatePassedFill(ctx: CanvasRenderingContext2D, height: number): CanvasGradient {
  const g = ctx.createLinearGradient(0, 0, 0, height);
  g.addColorStop(0, 'rgba(79,195,247,1)');
  g.addColorStop(0.35, 'rgba(79,195,247,0.85)');
  g.addColorStop(0.7, 'rgba(79,195,247,0.55)');
  g.addColorStop(1, 'rgba(79,195,247,0.25)');
  return g;
}

/** The area between the input and what passed, one closed shape per stretch with reduction. */
function reducedPath(
  peakY: Float32Array,
  passedY: Float32Array,
  grDb: Float32Array,
  xOf: (column: number) => number,
): Path2D {
  const path = new Path2D();
  const n = grDb.length;
  let c = 0;
  while (c < n) {
    if (grDb[c] <= GR_EPSILON_DB) {
      c++;
      continue;
    }
    let end = c;
    while (end < n && grDb[end] > GR_EPSILON_DB) end++;
    // With the column on either side, where both are the same, so it joins the cyan's edge.
    const from = Math.max(0, c - 1);
    const to = Math.min(n - 1, end);
    path.moveTo(xOf(from), peakY[from]);
    for (let k = from + 1; k <= to; k++) path.lineTo(xOf(k), peakY[k]);
    for (let k = to; k >= from; k--) path.lineTo(xOf(k), passedY[k]);
    path.closePath();
    c = end;
  }
  return path;
}

/** The reduction as a line down from the threshold (`yOf(0)`); none where there is no reduction. */
function reductionLine(
  grDb: Float32Array,
  xOf: (column: number) => number,
  yOf: (grDb: number) => number,
  width: number,
): Path2D {
  const path = new Path2D();
  const n = grDb.length;
  let drawing = false;
  for (let c = 0; c < n; c++) {
    if (grDb[c] <= GR_EPSILON_DB) {
      if (drawing) path.lineTo(xOf(c), yOf(0));
      drawing = false;
      continue;
    }
    if (drawing) path.lineTo(xOf(c), yOf(grDb[c]));
    else if (c === 0) path.moveTo(0, yOf(grDb[c]));
    else {
      path.moveTo(xOf(c - 1), yOf(0));
      path.lineTo(xOf(c), yOf(grDb[c]));
    }
    drawing = true;
  }
  if (drawing) path.lineTo(width, yOf(grDb[n - 1]));
  return path;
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
  /**
   * A gate (ZeroGate): what passes (input − reduction) in cyan; only where something was turned
   * down, the input behind it in grey; the reduction as an orange line down from the threshold. The
   * threshold at the bottom of the scale is off: no line.
   */
  gate?: boolean;
}

/** What the wave layer keeps between frames (made again when the size or scale changes). */
interface WaveCache {
  peakY: Float32Array;
  /** Where the input less its reduction is (a gate only). */
  passedY: Float32Array;
  grDb: Float32Array;
  blue: CanvasGradient | null;
  grey: CanvasGradient | null;
  red: CanvasGradient | null;
  /** The threshold y the red gradient was made for. */
  redFrom: number;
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
  gate = false,
}: ZeroWaveformViewProps) {
  const baseRef = useRef<HTMLCanvasElement | null>(null);
  const waveRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);
  const ringRef = useRef<WaveformRing | null>(null);
  const dirtyRef = useRef(true);
  const thresholdRef = useRef(thresholdDb);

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

  // Base: the background and the grid, when the size or the scale changes.
  useLayoutEffect(() => {
    const canvas = baseRef.current;
    if (!canvas) return;
    const ctx = setupMeterCanvas(canvas, width, height);
    if (!ctx) return;
    const yOf = (db: number) => height - meterUnit(scale, db) * height;
    ctx.fillStyle = BACKGROUND;
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const db of gridDb) {
      const y = Math.round(yOf(db)) + 0.5;
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
  }, [width, height, scale, gridDb]);

  // Overlay: the labels and the threshold line, when the size, the scale or the threshold changes.
  useLayoutEffect(() => {
    thresholdRef.current = thresholdDb;
    dirtyRef.current = true;
    const canvas = overlayRef.current;
    if (!canvas) return;
    const ctx = setupMeterCanvas(canvas, width, height);
    if (!ctx) return;
    const yOf = (db: number) => height - meterUnit(scale, db) * height;
    ctx.clearRect(0, 0, width, height);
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
    if (gate ? thresholdDb > scale.minDb : thresholdDb < 0) {
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 3]);
      const y = Math.round(yOf(thresholdDb)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }, [width, height, scale, labelsDb, thresholdDb, gate]);

  // Wave: one justified effect, redraws on the shared animation loop when something changed.
  useEffect(() => {
    dirtyRef.current = true;
    const yOf = (db: number) => height - meterUnit(scale, db) * height;
    // One column per CSS pixel: the loudest slice and the deepest reduction in it (the plugin
    //  draws every slice; on a phone several slices share a pixel).
    const columns = Math.max(1, Math.floor(width));
    const cache: WaveCache = {
      peakY: new Float32Array(columns),
      passedY: new Float32Array(columns),
      grDb: new Float32Array(columns),
      blue: null,
      grey: null,
      red: null,
      redFrom: Number.NaN,
    };
    const xOf = (c: number) => (c * width) / columns;
    const draw = () => {
      const canvas = waveRef.current;
      const ring = ringRef.current;
      if (!canvas || !ring) return;
      const ctx = setupMeterCanvas(canvas, width, height);
      if (!ctx) return;
      const threshold = thresholdRef.current;
      ctx.clearRect(0, 0, width, height);

      const { peakY, passedY, grDb } = cache;
      const perColumn = ring.length / columns;
      for (let c = 0; c < columns; c++) {
        const from = Math.floor(c * perColumn);
        const to = Math.max(from + 1, Math.floor((c + 1) * perColumn));
        let peak = 0;
        let passed = 0;
        let gr = 0;
        for (let i = from; i < to && i < ring.length; i++) {
          peak = Math.max(peak, ring.peakAt(i));
          if (gate) passed = Math.max(passed, ring.peakAt(i) * 10 ** (-ring.grDbAt(i) / 20));
          gr = Math.max(gr, ring.grDbAt(i));
        }
        peakY[c] = yOf(linToDb(peak, scale.minDb));
        passedY[c] = yOf(linToDb(passed, scale.minDb));
        grDb[c] = gr;
      }
      const pathOf = (ys: Float32Array) => {
        const path = new Path2D();
        path.moveTo(0, height);
        for (let c = 0; c < columns; c++) path.lineTo(xOf(c), ys[c]);
        path.lineTo(width, ys[columns - 1]);
        path.lineTo(width, height);
        path.closePath();
        return path;
      };
      if (gate) {
        // Between the input and what passed: nothing where nothing was turned down. Not under the
        //  cyan, which would look muddy with grey showing through.
        ctx.fillStyle = GATE_REDUCED;
        ctx.fill(reducedPath(peakY, passedY, grDb, xOf));
        cache.blue ??= gatePassedFill(ctx, height);
        ctx.fillStyle = cache.blue;
        ctx.fill(pathOf(passedY));
        ctx.strokeStyle = GATE_LINE;
        ctx.lineWidth = GATE_LINE_WIDTH;
        ctx.lineJoin = 'bevel';
        const lowest = height - GATE_LINE_WIDTH / 2;
        const lineY = (gr: number) => Math.min(lowest, yOf(threshold - gr));
        ctx.stroke(reductionLine(grDb, xOf, lineY, width));
        return;
      }
      // The envelope once, filled in blue and (above the threshold) in grey.
      const envelope = pathOf(peakY);
      cache.blue ??= verticalFade(ctx, 0, height, '79,195,247', [1, 0.85, 0.5, 0.1, 0.02]);
      ctx.fillStyle = cache.blue;
      ctx.fill(envelope);

      const yThreshold = yOf(threshold);
      if (yThreshold > 0) {
        // Above the threshold: what the limiter takes away, in grey.
        cache.grey ??= verticalFade(ctx, 0, height, '160,160,160', [1, 0.85, 0.5, 0.1, 0.02]);
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, width, yThreshold);
        ctx.clip();
        ctx.fillStyle = cache.grey;
        ctx.fill(envelope);
        ctx.restore();
      }
      if (yThreshold < height) {
        // Gain reduction hanging down from the threshold line.
        if (cache.redFrom !== yThreshold || !cache.red) {
          cache.red = verticalFade(
            ctx,
            yThreshold,
            height,
            '255,82,82',
            [0.75, 0.6, 0.35, 0.07, 0.02],
          );
          cache.redFrom = yThreshold;
        }
        ctx.fillStyle = cache.red;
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
    };
    draw();
    dirtyRef.current = false;
    return subscribeMeterFrames(() => {
      if (!dirtyRef.current) return;
      dirtyRef.current = false;
      draw();
    });
  }, [width, height, scale, gate]);

  const layer = {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    display: 'block',
  } as const;
  return (
    <Box
      sx={{
        position: 'relative',
        width,
        height,
        borderRadius: '2px',
        border: '1px solid #333',
        overflow: 'hidden',
        bgcolor: BACKGROUND,
        // The 30 Hz redraws stay inside this box.
        contain: 'strict',
      }}
    >
      <canvas ref={baseRef} style={layer} />
      <canvas ref={waveRef} style={layer} />
      <canvas ref={overlayRef} style={layer} />
    </Box>
  );
}
