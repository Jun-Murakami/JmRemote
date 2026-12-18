// TinyVU needle math: the same scale, ballistics and lamp timing as the plugin window.

import { describe, expect, it } from 'vitest';
import {
  angleToPosition,
  peakLampIntensity,
  positionToAngle,
  targetAngle,
  VU_CLIP_ANGLE,
  VU_MAX_ANGLE,
  VU_MIN_ANGLE,
  VuBallistics,
  vuValueToAngle,
} from '../vu';

describe('vuValueToAngle', () => {
  it('puts the printed scale marks where the plugin draws them', () => {
    const marks: [number, number][] = [
      [-20, -23],
      [-10, -16],
      [-7, -12],
      [-5, -8],
      [-3, -3],
      [-2, 0],
      [-1, 3.5],
      [0, 8],
      [1, 13],
      [2, 18],
      [3, 25],
    ];
    for (const [vu, angle] of marks) expect(vuValueToAngle(vu), `${vu} VU`).toBeCloseTo(angle, 9);
  });

  it('never moves backwards as the level rises', () => {
    let last = -Infinity;
    for (let vu = -25; vu <= 4; vu += 0.05) {
      const a = vuValueToAngle(vu);
      expect(a).toBeGreaterThanOrEqual(last);
      last = a;
    }
  });
});

describe('targetAngle', () => {
  it('measures against the reference level (0 VU = reference dBFS)', () => {
    expect(targetAngle(-18, -18)).toBeCloseTo(8, 9); // 0 VU
    expect(targetAngle(-14, -14)).toBeCloseTo(8, 9);
    expect(targetAngle(-21, -18)).toBeCloseTo(-3, 9); // -3 VU
  });

  it('rests at the stops for silence, missing levels and overload', () => {
    expect(targetAngle(null, -18)).toBe(VU_MIN_ANGLE);
    expect(targetAngle(-120, -18)).toBe(VU_MIN_ANGLE);
    expect(targetAngle(Number.NaN, -18)).toBe(VU_MIN_ANGLE);
    expect(targetAngle(-60, -18)).toBe(VU_MIN_ANGLE);
    expect(targetAngle(0, -18)).toBe(VU_MAX_ANGLE);
  });
});

describe('VuBallistics', () => {
  const settle = (seconds: number, fps: number) => {
    const b = new VuBallistics();
    let x = 0;
    for (let i = 0; i < Math.round(seconds * fps); i++) x = b.process(1, 1 / fps);
    return x;
  };

  it('reaches 99 % of a step in T99 = 0.35 s, at any frame rate', () => {
    for (const fps of [30, 60, 120]) {
      expect(settle(0.3, fps), `${fps} fps, 0.30 s`).toBeLessThan(0.99);
      expect(settle(0.36, fps), `${fps} fps, 0.36 s`).toBeGreaterThan(0.99);
    }
  });

  it('never overshoots, even after a long gap between frames', () => {
    const b = new VuBallistics();
    expect(b.process(1, 5)).toBeLessThanOrEqual(1);
    let x = 0;
    for (let i = 0; i < 200; i++) {
      x = b.process(1, 1 / 60);
      expect(x).toBeLessThanOrEqual(1 + 1e-12);
    }
    expect(x).toBeCloseTo(1, 6);
  });

  it('holds still for a zero time step', () => {
    const b = new VuBallistics();
    b.process(1, 0.1);
    const x = b.process(0, 0);
    expect(b.process(0, 0)).toBe(x);
  });
});

describe('dial position', () => {
  it('maps the needle range to 0..1 and back', () => {
    expect(angleToPosition(VU_MIN_ANGLE)).toBe(0);
    expect(angleToPosition(VU_MAX_ANGLE)).toBe(1);
    expect(positionToAngle(angleToPosition(VU_CLIP_ANGLE))).toBeCloseTo(VU_CLIP_ANGLE, 12);
  });
});

describe('peakLampIntensity', () => {
  it('is off until the needle reaches the clip angle', () => {
    expect(peakLampIntensity(null)).toBe(0);
  });

  it('stays on for 1 s, then fades out over 5 s', () => {
    expect(peakLampIntensity(0)).toBe(1);
    expect(peakLampIntensity(1000)).toBe(1);
    expect(peakLampIntensity(3500)).toBeCloseTo(0.5, 9);
    expect(peakLampIntensity(6000)).toBe(0);
    expect(peakLampIntensity(60000)).toBe(0);
  });
});
