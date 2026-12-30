import Box from '@mui/material/Box';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { type MeterReader, meterUnit, subscribeMeterFrames } from '../../core';
import { prepareCanvas } from '../zerocomp/CurveGraph';
import {
  type GateCurve,
  gateDotDb,
  gateReductionDb,
  LEVEL_SCALE,
  THRESHOLD_OFF_DB,
} from './params';

// ZeroGate's CURVE (RatioGraph.tsx): input → output in dB from -80 to 0 on both axes, the 1:1 line,
// the static curve, the threshold and (fainter) the level it closes at, and a dot at the detector's
// level: on the curve while the gate turns down, on the 1:1 line while it is open.
//
// Two stacked canvases, as ZeroComp's: the graph for the size and the parameters, the dot on the
// shared animation loop.

const { minDb: MIN_DB, maxDb: MAX_DB } = LEVEL_SCALE;

export interface CurveGraphProps extends GateCurve {
  width: number;
  height: number;
  hysteresisDb: number;
  /** The detector's level and the reduction, in dB. Keep them stable. */
  readDetector: MeterReader;
  readReduction: MeterReader;
}

export function CurveGraph({
  width,
  height,
  duck,
  thresholdDb,
  ratio,
  rangeDb,
  kneeDb,
  hysteresisDb,
  readDetector,
  readReduction,
}: CurveGraphProps) {
  const graphRef = useRef<HTMLCanvasElement | null>(null);
  const dotRef = useRef<HTMLCanvasElement | null>(null);
  const lastRef = useRef({ detectorDb: MIN_DB as number, grDb: 0 });

  useLayoutEffect(() => {
    const ctx = prepareCanvas(graphRef.current, width, height);
    if (!ctx) return;
    const x = (db: number) => meterUnit(LEVEL_SCALE, db) * width;
    const y = (db: number) => height - meterUnit(LEVEL_SCALE, db) * height;
    ctx.fillStyle = '#1a1a1a';
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = '#333';
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    for (let db = MAX_DB - 10; db > MIN_DB; db -= 10) {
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
    ctx.moveTo(0, height);
    ctx.lineTo(width, 0);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.strokeStyle = '#4fc3f7';
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    const curve = { duck, thresholdDb, ratio, rangeDb, kneeDb };
    for (let px = 0; px <= width; px++) {
      const inDb = MIN_DB + (px / width) * (MAX_DB - MIN_DB);
      const outDb = inDb - gateReductionDb(inDb, curve);
      // Below the graph the curve leaves it, instead of running along the bottom edge.
      const outY = outDb < MIN_DB ? height + 4 : y(outDb);
      if (px === 0) ctx.moveTo(px, outY);
      else ctx.lineTo(px, outY);
    }
    ctx.stroke();

    const dash = (db: number, color: string) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(x(db) + 0.5, 0);
      ctx.lineTo(x(db) + 0.5, height);
      ctx.stroke();
      ctx.setLineDash([]);
    };
    if (thresholdDb <= THRESHOLD_OFF_DB) return;
    dash(thresholdDb, 'rgba(255,171,0,0.6)');
    const closeDb = thresholdDb - hysteresisDb;
    if (hysteresisDb > 0 && closeDb > MIN_DB) dash(closeDb, 'rgba(255,171,0,0.28)');
  }, [width, height, duck, thresholdDb, ratio, rangeDb, kneeDb, hysteresisDb]);

  // The dot: one justified effect, follows the detector on the shared animation loop, and moves with
  // the curve when a parameter changes.
  useEffect(() => {
    const curve = { duck, thresholdDb, ratio, rangeDb, kneeDb };
    const draw = (detectorDb: number, grDb: number) => {
      const ctx = prepareCanvas(dotRef.current, width, height);
      if (!ctx) return;
      ctx.clearRect(0, 0, width, height);
      if (!(detectorDb > MIN_DB)) return;
      const dotX = meterUnit(LEVEL_SCALE, detectorDb) * width;
      const dotY = height - meterUnit(LEVEL_SCALE, gateDotDb(detectorDb, grDb, curve)) * height;
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.beginPath();
      ctx.arc(dotX, dotY, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#4fc3f7';
      ctx.beginPath();
      ctx.arc(dotX, dotY, 4, 0, Math.PI * 2);
      ctx.fill();
    };
    draw(lastRef.current.detectorDb, lastRef.current.grDb);
    return subscribeMeterFrames((levels) => {
      const detectorDb = Math.max(MIN_DB, readDetector(levels));
      const grDb = readReduction(levels);
      const last = lastRef.current;
      if (Math.abs(detectorDb - last.detectorDb) < 0.1 && Math.abs(grDb - last.grDb) < 0.1) return;
      lastRef.current = { detectorDb, grDb };
      draw(detectorDb, grDb);
    });
  }, [width, height, duck, thresholdDb, ratio, rangeDb, kneeDb, readDetector, readReduction]);

  const layer = {
    position: 'absolute',
    inset: 0,
    width: '100%',
    height: '100%',
    display: 'block',
  } as const;
  return (
    <Box
      aria-label="Gate curve"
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
