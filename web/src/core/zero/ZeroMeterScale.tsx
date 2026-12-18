import { useEffect, useRef } from 'react';
import { zeroControlColors } from '../../design';
import { type MeterScale, meterUnit } from './meterScale';
import { crispY, setupMeterCanvas } from './ZeroMeterBar';

interface ZeroMeterScaleProps {
  scale: MeterScale;
  /** dB values to label, e.g. [0, -6, -12, ...]; shown without the minus sign as in the plugins. */
  marks: readonly number[];
  width: number;
  /** Height of the bars it stands beside; the canvas adds `pad` above and below for the labels. */
  height: number;
  pad?: number;
}

/**
 * The scale between two meter groups (MixCompare's CenterScale): a line across the full width at
 * each mark with the label in a gap in the middle.
 */
export function ZeroMeterScale({ scale, marks, width, height, pad = 12 }: ZeroMeterScaleProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cssHeight = height + pad * 2;

  // One justified effect: static canvas drawing, redone when the size or the scale changes.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = setupMeterCanvas(canvas, width, cssHeight);
    if (!ctx) return;
    ctx.clearRect(0, 0, width, cssHeight);
    ctx.strokeStyle = zeroControlColors.scaleLine;
    ctx.fillStyle = zeroControlColors.scaleText;
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 1;
    const centerX = width / 2;
    for (const db of marks) {
      const y = pad + height - meterUnit(scale, db) * height;
      const label = db === 0 ? '0' : `${Math.abs(db)}`;
      const gap = Math.max(20, Math.ceil(ctx.measureText(label).width) + 10);
      const ya = crispY(y);
      ctx.beginPath();
      ctx.moveTo(0, ya);
      ctx.lineTo(centerX - gap / 2, ya);
      ctx.moveTo(centerX + gap / 2, ya);
      ctx.lineTo(width, ya);
      ctx.stroke();
      ctx.fillText(label, Math.round(centerX), Math.round(y));
    }
  }, [scale, marks, width, height, pad, cssHeight]);

  return <canvas ref={canvasRef} style={{ width, height: cssHeight, display: 'block' }} />;
}
