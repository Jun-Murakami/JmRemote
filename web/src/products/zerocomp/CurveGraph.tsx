import Box from '@mui/material/Box';
import { useEffect, useRef } from 'react';
import { type MeterReader, subscribeMeterFrames } from '../../core';
import { compressorOutputDb } from './params';

// ZeroComp's CURVE (RatioGraph.tsx): input → output in dB from -60 to 0 on both axes, the 1:1 line,
// the static curve (shifted up by the auto makeup), the threshold, and a dot where the current
// input level sits on the curve. The dot follows the meter frames on the shared animation loop.

const MIN_DB = -60;
const MAX_DB = 0;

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

export function CurveGraph({
  width,
  height,
  thresholdDb,
  ratio,
  kneeDb,
  makeupDb,
  readInput,
}: CurveGraphProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const readRef = useRef(readInput);
  readRef.current = readInput;

  // One justified effect: redraws on the shared animation loop when the dot or the curve changed.
  useEffect(() => {
    const x = (db: number) =>
      ((Math.max(MIN_DB, Math.min(MAX_DB, db)) - MIN_DB) / (MAX_DB - MIN_DB)) * width;
    const y = (db: number) =>
      height - ((Math.max(MIN_DB, Math.min(MAX_DB, db)) - MIN_DB) / (MAX_DB - MIN_DB)) * height;
    const draw = (inputDb: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
      const w = Math.round(width * dpr);
      const h = Math.round(height * dpr);
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = '#1a1a1a';
      ctx.fillRect(0, 0, width, height);

      ctx.strokeStyle = '#333';
      ctx.lineWidth = 0.5;
      for (let db = -6; db >= MIN_DB; db -= 6) {
        ctx.beginPath();
        ctx.moveTo(x(db) + 0.5, 0);
        ctx.lineTo(x(db) + 0.5, height);
        ctx.moveTo(0, y(db) + 0.5);
        ctx.lineTo(width, y(db) + 0.5);
        ctx.stroke();
      }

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

      if (inputDb > MIN_DB) {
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
      }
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

  return (
    <Box
      component="canvas"
      ref={canvasRef}
      aria-label="Compressor curve"
      sx={{ width, height, display: 'block', borderRadius: '4px', border: '1px solid #333' }}
    />
  );
}
