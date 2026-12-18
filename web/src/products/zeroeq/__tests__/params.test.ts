// ZeroEQ's parameter conversions, number formats and EQ curve must match the plugin
// (ParameterIDs.h, numberFormat.ts, BandDefs.ts, eqCurve.ts).

import { describe, expect, it } from 'vitest';
import {
  BANDS,
  butterworthBiquadQs,
  choiceIndex,
  choiceNorm,
  FREQ,
  formatGain,
  formatHz,
  formatQ,
  GAIN,
  parseHz,
  parseNumber,
  Q,
  slopeStagesFor,
} from '../bands';
import { type BandCurveState, sampleCurveDb, sampleSingleBandDb } from '../eqCurve';

const SR = 48000;

const band = (over: Partial<BandCurveState>): BandCurveState => ({
  on: true,
  type: 'Bell',
  freqHz: 1000,
  gainDb: 0,
  q: 1,
  slopeDbPerOct: 12,
  ...over,
});

describe('ZeroEQ parameters', () => {
  it('has the plugin’s 11 fixed bands', () => {
    expect(BANDS.map((b) => b.type)).toEqual([
      'HighPass',
      'HighPass',
      'LowShelf',
      'Bell',
      'Bell',
      'Bell',
      'Bell',
      'Bell',
      'Bell',
      'HighShelf',
      'LowPass',
    ]);
    expect(BANDS.filter((b) => b.isSlopeType).map((b) => b.index)).toEqual([0, 1, 10]);
  });

  it('maps frequency and Q on log ranges and gain linearly', () => {
    expect(FREQ.toNorm(20)).toBeCloseTo(0);
    expect(FREQ.toNorm(20000)).toBeCloseTo(1);
    expect(FREQ.fromNorm(0.5)).toBeCloseTo(Math.sqrt(20 * 20000), 3);
    expect(Q.fromNorm(Q.toNorm(0.75))).toBeCloseTo(0.75, 6);
    expect(GAIN.toNorm(0)).toBeCloseTo(0.5);
    expect(GAIN.fromNorm(1)).toBeCloseTo(32);
  });

  it('round-trips choice indices', () => {
    for (let i = 0; i < 6; i++) expect(choiceIndex(choiceNorm(i, 6), 6)).toBe(i);
  });

  it('formats and parses values like the plugin', () => {
    expect(formatHz(2499.6)).toBe('2500');
    expect(parseHz('2.5k')).toBe(2500);
    expect(parseHz('120 Hz')).toBe(120);
    expect(parseHz('abc')).toBeNull();
    expect(formatGain(2.5)).toBe('+2.5');
    expect(formatGain(-0.01)).toBe('0.0');
    expect(parseNumber('-3 dB')).toBe(-3);
    expect(formatQ(0.706)).toBe('0.71');
    expect(formatQ(12)).toBe('12.0');
  });

  it('builds Butterworth stages for each slope', () => {
    expect(butterworthBiquadQs(2)[0]).toBeCloseTo(Math.SQRT1_2, 6);
    expect(slopeStagesFor(6)).toEqual({ biquadQs: [], has1stOrder: true });
    expect(slopeStagesFor(18).biquadQs).toHaveLength(1);
    expect(slopeStagesFor(18).has1stOrder).toBe(true);
    expect(slopeStagesFor(48).biquadQs).toHaveLength(4);
  });
});

describe('ZeroEQ curve', () => {
  it('a bell peaks at its gain at its frequency', () => {
    const [db] = sampleCurveDb([band({ gainDb: 6 })], [1000], SR);
    expect(db).toBeCloseTo(6, 1);
  });

  it('a band that is off draws nothing', () => {
    const out = sampleSingleBandDb(band({ on: false, gainDb: 6 }), [1000, 2000], SR);
    expect(Array.from(out)).toEqual([0, 0]);
  });

  it('a high-pass falls by about its slope one octave below its corner', () => {
    for (const slope of [12, 24, 48]) {
      const [at, below] = sampleCurveDb(
        [band({ type: 'HighPass', freqHz: 1000, slopeDbPerOct: slope })],
        [1000, 250],
        SR,
      );
      expect(at).toBeCloseTo(-3, 0); // Butterworth: -3 dB at the corner
      // Two octaves below: close to 2 × slope (the knee still takes a little).
      expect(below).toBeLessThan(-2 * slope + 3);
      expect(below).toBeGreaterThan(-2 * slope - 1);
    }
  });

  it('shelves reach their gain away from the corner', () => {
    const [low] = sampleCurveDb([band({ type: 'LowShelf', freqHz: 500, gainDb: 4 })], [30], SR);
    const [high] = sampleCurveDb(
      [band({ type: 'HighShelf', freqHz: 2000, gainDb: -5 })],
      [18000],
      SR,
    );
    expect(low).toBeCloseTo(4, 1);
    expect(high).toBeCloseTo(-5, 1);
  });

  it('cascades bands as a dB sum', () => {
    const a = band({ freqHz: 500, gainDb: 3 });
    const b = band({ freqHz: 4000, gainDb: -2 });
    const axis = [200, 1000, 8000];
    const sum = sampleCurveDb([a, b], axis, SR);
    const sa = sampleSingleBandDb(a, axis, SR);
    const sb = sampleSingleBandDb(b, axis, SR);
    for (let i = 0; i < axis.length; i++) expect(sum[i]).toBeCloseTo(sa[i] + sb[i], 5);
  });
});
