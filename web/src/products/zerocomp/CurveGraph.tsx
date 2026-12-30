import Box from '@mui/material/Box';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { type MeterReader, subscribeMeterFrames } from '../../core';
import { compressorOutputDb } from './params';

// ZeroComp's CURVE (RatioGraph.tsx): input → output in dB from -60 to 0 on both axes, the 1:1 line,
// the static curve (shifted up by the auto makeup), the threshold, and a dot where the current
// input level sits on the curve.
//
// Two stacked canvases: the graph (grid, 1:1 line, curve, threshold) is drawn only when the size
// or a parameter changes; the dot has a layer of its own, redrawn on the shared animation loop
// when the input level moves (it used to redraw the whole graph 30 times a second).

const MIN_DB = -60;
const MAX_DB = 0;
const MAX_DPR = 2;

export interface CurveGraphProps {
  width: number;
  height: number;
  thresholdDb: number;
  ratio: number;
  kneeDb: number;
  makeupDb: number;
  /** The input level for the dot (dB or LKFS, as the meter mode reads it). Keep it stable. */
  readInput: MeterReader;
}

/** Sizes a canvas for the screen's resolution and returns a context in CSS pixels. */
export function prepareCanvas(canvas: HTMLCanvasElement | null, width: number, height: number) {
  if (!canvas) return null;
  const dpr = Math.min(MAX_DPR, Math.max(1, window.devicePixelRatio || 1));
  const w = Math.round(width * dpr);
  const h = Math.round(height * dpr);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

export function CurveGraph({
  width,
  height,
  thresholdDb,
  ratio,
  kneeDb,
  makeupDb,
  readInput,
}: CurveGraphProps) {
  const graphRef = useRef<HTMLCanvasElement | null>(null);
  const dotRef = useRef<HTMLCanvasElement | null>(null);
  const readRef = useRef(readInput);
  readRef.current = readInput;

  const x = (db: number) =>
    ((Math.max(MIN_DB, Math.min(MAX_DB, db)) - MIN_DB) / (MAX_DB - MIN_DB)) * width;
  const y = (db: number) =>
    height - ((Math.max(MIN_DB, Math.min(MAX_DB, db)) - MIN_DB) / (MAX_DB - MIN_DB)) * height;

  // The graph: when the size or a parameter changes.
  // biome-ignore lint/correctness/useExhaustiveDependencies: x / y follow width and height.
  useLayoutEffect(() => {
    const ctx = prepareCanvas(graphRef.current, width, height);
    if (!ctx) return;
    ctx.fillStyle = '#1a1a1a';
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = '#333';
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    for (let db = -6; db >= MIN_DB; db -= 6) {
      ctx.moveTo(x(db) + 0.5, 0);
      ctx.lineTo(x(db) + 0.5, height);
      ctx.moveTo(0, y(db) + 0.5);
      ctx.lineTo(width, y(db) + 0.5);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(120,120,120,0.6)';
    ctx.setLineDash([3, 3]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x(MIN_DB), y(MIN_DB));
    ctx.lineTo(x(MAX_DB), y(MAX_DB));
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = '#4fc3f7';
    ctx.lineWidth = 2;
    ctx.beginPath();
    const step = Math.max(1, Math.floor(width / 240));
    for (let px = 0; px <= width; px += step) {
      const inDb = MIN_DB + (px / width) * (MAX_DB - MIN_DB);
      const outY = y(compressorOutputDb(inDb, thresholdDb, ratio, kneeDb) + makeupDb);
      if (px === 0) ctx.moveTo(px, outY);
      else ctx.lineTo(px, outY);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255,171,0,0.6)';
    ctx.setLineDash([2, 3]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x(thresholdDb) + 0.5, 0);
    ctx.lineTo(x(thresholdDb) + 0.5, height);
    ctx.stroke();
    ctx.setLineDash([]);
  }, [width, height, thresholdDb, ratio, kneeDb, makeupDb]);

  // The dot: one justified effect, follows the input level on the shared animation loop.
  // biome-ignore lint/correctness/useExhaustiveDependencies: x / y follow width and height.
  useEffect(() => {
    const draw = (inputDb: number) => {
      const ctx = prepareCanvas(dotRef.current, width, height);
      if (!ctx) return;
      ctx.clearRect(0, 0, width, height);
      if (inputDb <= MIN_DB) return;
      const dotX = x(inputDb);
      const dotY = y(compressorOutputDb(inputDb, thresholdDb, ratio, kneeDb) + makeupDb);
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.beginPath();
      ctx.arc(dotX, dotY, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#4fc3f7';
      ctx.beginPath();
      ctx.arc(dotX, dotY, 4, 0, Math.PI * 2);
      ctx.fill();
    };
    let last = MIN_DB;
    draw(last);
    return subscribeMeterFrames((levels) => {
      const db = readRef.current(levels);
      const next = Number.isFinite(db) ? db : MIN_DB;
      if (Math.abs(next - last) < 0.1) return;
      last = next;
      draw(next);
    });
  }, [width, height, thresholdDb, ratio, kneeDb, makeupDb]);

  const layer = {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    display: 'block',
  } as const;
  return (
    <Box
      aria-label="Compressor curve"
      role="img"
      sx={{
        position: 'relative',
        width,
        height,
        borderRadius: '4px',
        border: '1px solid #333',
        overflow: 'hidden',
        bgcolor: '#1a1a1a',
        contain: 'strict',
      }}
    >
      <canvas ref={graphRef} style={layer} />
      <canvas ref={dotRef} style={layer} />
    </Box>
  );
}
