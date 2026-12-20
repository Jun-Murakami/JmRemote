// The graph's curve layer computes again only the bands that changed (SpectrumGraph.tsx
// updateCurves); the sum must stay the response of the whole EQ.

import { describe, expect, it } from 'vitest';
import { BANDS, bandParamId, FREQ, GAIN, Q } from '../bands';
import { sampleCurveDb } from '../eqCurve';
import { curveCache, updateCurves } from '../SpectrumGraph';
import { type BandValues, bandValues } from '../useBands';

/** Every band at its default, with some parameters set (normalized values by parameter id). */
function bandsWith(norms: Record<string, number>): BandValues[] {
  return BANDS.map((def) => bandValues(def, (id) => norms[id]));
}

function wholeEq(bands: readonly BandValues[], freqs: readonly number[]): Float32Array {
  return sampleCurveDb(
    bands.map((b) => ({
      on: b.on,
      type: b.def.type,
      freqHz: b.freqHz,
      gainDb: b.gainDb,
      q: b.q,
      slopeDbPerOct: b.slopeDb,
    })),
    freqs,
    48000,
  );
}

describe('ZeroEQ graph curves', () => {
  it('sums the bands it keeps to the response of the whole EQ, after any change', () => {
    const cache = curveCache(390);
    expect(cache.freqs).toHaveLength(384);
    const norms: Record<string, number> = {
      [bandParamId.on(0)]: 1,
      [bandParamId.gain(4)]: GAIN.toNorm(6),
      [bandParamId.freq(4)]: FREQ.toNorm(1000),
      [bandParamId.q(4)]: Q.toNorm(2),
    };
    const steps: Record<string, number>[] = [
      {},
      { [bandParamId.gain(4)]: GAIN.toNorm(-9) },
      { [bandParamId.freq(7)]: FREQ.toNorm(6000), [bandParamId.gain(7)]: GAIN.toNorm(3) },
      { [bandParamId.on(4)]: 0 },
      { [bandParamId.on(4)]: 1, [bandParamId.slope(0)]: 0.6 },
    ];
    for (const step of steps) {
      Object.assign(norms, step);
      const bands = bandsWith(norms);
      updateCurves(cache, bands);
      const expected = wholeEq(bands, cache.freqs);
      for (let i = 0; i < expected.length; i++) expect(cache.full[i]).toBeCloseTo(expected[i], 3);
    }
  });

  it('computes again only the band that changed', () => {
    const cache = curveCache(200);
    expect(cache.freqs).toHaveLength(200);
    updateCurves(cache, bandsWith({}));
    const before = [...cache.single];
    updateCurves(cache, bandsWith({ [bandParamId.gain(5)]: GAIN.toNorm(4) }));
    cache.single.forEach((curve, i) => {
      if (i === 5) expect(curve).not.toBe(before[i]);
      else expect(curve).toBe(before[i]);
    });
  });
});
