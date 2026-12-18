// The slice history behind the Zero series waveform display.

import { describe, expect, it } from 'vitest';
import { appendFrameSlices, WaveformRing } from '../zero/waveformRing';
import { grUnit } from '../zero/ZeroGainReductionBar';

describe('WaveformRing', () => {
  it('keeps the newest slices, oldest first', () => {
    const ring = new WaveformRing(3);
    for (const v of [0.1, 0.2, 0.3, 0.4]) ring.push(v, v * 10);
    expect([0, 1, 2].map((i) => ring.peakAt(i))).toEqual([
      expect.closeTo(0.2, 6),
      expect.closeTo(0.3, 6),
      expect.closeTo(0.4, 6),
    ]);
    expect(ring.grDbAt(2)).toBeCloseTo(4, 6);
  });

  it('stores nothing negative or non-finite', () => {
    const ring = new WaveformRing(2);
    ring.push(Number.NaN, -3);
    ring.push(-1, Number.POSITIVE_INFINITY);
    expect([ring.peakAt(0), ring.grDbAt(0), ring.peakAt(1), ring.grDbAt(1)]).toEqual([0, 0, 0, 0]);
  });
});

describe('appendFrameSlices', () => {
  const fields = { count: 0, peaks: [1, 2, 3], grDbs: [4, 5, 6] };

  it('appends as many slices as the frame announces', () => {
    const ring = new WaveformRing(4);
    expect(appendFrameSlices(ring, [2, 0.5, 0.25, 0.9, 1, 2, 3], fields)).toBe(2);
    expect(ring.peakAt(2)).toBeCloseTo(0.5, 6);
    expect(ring.peakAt(3)).toBeCloseTo(0.25, 6);
    expect(ring.grDbAt(3)).toBeCloseTo(2, 6);
  });

  it('never reads past the slice fields, and ignores a broken count', () => {
    const ring = new WaveformRing(8);
    expect(appendFrameSlices(ring, [99, 0.1, 0.1, 0.1, 0, 0, 0], fields)).toBe(3);
    expect(appendFrameSlices(ring, [Number.NaN, 0, 0, 0, 0, 0, 0], fields)).toBe(0);
    expect(appendFrameSlices(ring, [-2, 0, 0, 0, 0, 0, 0], fields)).toBe(0);
  });
});

describe('grUnit', () => {
  it('maps 0..30 dB of reduction linearly down the bar', () => {
    expect(grUnit(0)).toBe(0);
    expect(grUnit(15)).toBeCloseTo(0.5, 9);
    expect(grUnit(45)).toBe(1);
    expect(grUnit(Number.NaN)).toBe(0);
  });
});
