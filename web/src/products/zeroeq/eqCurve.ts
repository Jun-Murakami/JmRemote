// ZeroEQ's curve (the plugin's eqCurve.ts): RBJ cookbook biquads as JUCE's IIR::Coefficients,
// HP / LP as Butterworth cascades by slope; each band's magnitude in dB, summed for the curve.

import type { BandType } from './bands';
import { resonanceScaleFromGainDb, slopeStagesFor } from './bands';

export interface BandCurveState {
  on: boolean;
  type: BandType;
  freqHz: number;
  gainDb: number;
  q: number;
  /** HP / LP only (default 12). */
  slopeDbPerOct?: number;
}

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a0: number;
  a1: number;
  a2: number;
}

function coeffsFor(band: BandCurveState, sampleRate: number): BiquadCoeffs {
  const f0 = Math.max(10, Math.min(sampleRate * 0.49, band.freqHz));
  const q = Math.max(0.1, band.q);
  const a = 10 ** (band.gainDb / 40);
  const w0 = (2 * Math.PI * f0) / sampleRate;
  const cosw0 = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);

  switch (band.type) {
    case 'Bell':
      return {
        b0: 1 + alpha * a,
        b1: -2 * cosw0,
        b2: 1 - alpha * a,
        a0: 1 + alpha / a,
        a1: -2 * cosw0,
        a2: 1 - alpha / a,
      };
    case 'LowShelf': {
      const s = 2 * Math.sqrt(a) * alpha;
      return {
        b0: a * (a + 1 - (a - 1) * cosw0 + s),
        b1: 2 * a * (a - 1 - (a + 1) * cosw0),
        b2: a * (a + 1 - (a - 1) * cosw0 - s),
        a0: a + 1 + (a - 1) * cosw0 + s,
        a1: -2 * (a - 1 + (a + 1) * cosw0),
        a2: a + 1 + (a - 1) * cosw0 - s,
      };
    }
    case 'HighShelf': {
      const s = 2 * Math.sqrt(a) * alpha;
      return {
        b0: a * (a + 1 + (a - 1) * cosw0 + s),
        b1: -2 * a * (a - 1 + (a + 1) * cosw0),
        b2: a * (a + 1 + (a - 1) * cosw0 - s),
        a0: a + 1 - (a - 1) * cosw0 + s,
        a1: 2 * (a - 1 - (a + 1) * cosw0),
        a2: a + 1 - (a - 1) * cosw0 - s,
      };
    }
    case 'HighPass':
      return {
        b0: (1 + cosw0) / 2,
        b1: -(1 + cosw0),
        b2: (1 + cosw0) / 2,
        a0: 1 + alpha,
        a1: -2 * cosw0,
        a2: 1 - alpha,
      };
    case 'LowPass':
      return {
        b0: (1 - cosw0) / 2,
        b1: 1 - cosw0,
        b2: (1 - cosw0) / 2,
        a0: 1 + alpha,
        a1: -2 * cosw0,
        a2: 1 - alpha,
      };
  }
}

function firstOrderCoeffs(
  type: 'HighPass' | 'LowPass',
  freqHz: number,
  sampleRate: number,
): BiquadCoeffs {
  const f = Math.max(10, Math.min(sampleRate * 0.49, freqHz));
  const k = Math.tan((Math.PI * f) / sampleRate);
  const a1 = (k - 1) / (k + 1);
  if (type === 'LowPass') {
    const g = k / (k + 1);
    return { b0: g, b1: g, b2: 0, a0: 1, a1, a2: 0 };
  }
  const g = 1 / (k + 1);
  return { b0: g, b1: -g, b2: 0, a0: 1, a1, a2: 0 };
}

function magnitudeDb(c: BiquadCoeffs, freqHz: number, sampleRate: number): number {
  const w = (2 * Math.PI * freqHz) / sampleRate;
  const cos1 = Math.cos(w);
  const sin1 = Math.sin(w);
  const cos2 = Math.cos(2 * w);
  const sin2 = Math.sin(2 * w);
  const bRe = c.b0 + c.b1 * cos1 + c.b2 * cos2;
  const bIm = -c.b1 * sin1 - c.b2 * sin2;
  const aRe = c.a0 + c.a1 * cos1 + c.a2 * cos2;
  const aIm = -c.a1 * sin1 - c.a2 * sin2;
  const aMag2 = aRe * aRe + aIm * aIm;
  if (aMag2 < 1e-30) return -120;
  return 10 * Math.log10((bRe * bRe + bIm * bIm) / aMag2);
}

function stagesFor(band: BandCurveState, sampleRate: number): BiquadCoeffs[] {
  if (band.type === 'Bell' || band.type === 'LowShelf' || band.type === 'HighShelf') {
    return [coeffsFor(band, sampleRate)];
  }
  const { biquadQs, has1stOrder } = slopeStagesFor(band.slopeDbPerOct ?? 12);
  const scale = resonanceScaleFromGainDb(band.gainDb);
  const stages = biquadQs.map((q) =>
    coeffsFor({ ...band, q: Math.max(0.1, Math.min(18, q * scale)) }, sampleRate),
  );
  if (has1stOrder) stages.push(firstOrderCoeffs(band.type, band.freqHz, sampleRate));
  return stages;
}

/** One band alone (for its coloured fill); all zeros when it is off. */
export function sampleSingleBandDb(
  band: BandCurveState,
  freqAxis: readonly number[],
  sampleRate: number,
): Float32Array {
  const out = new Float32Array(freqAxis.length);
  if (!band.on) return out;
  const stages = stagesFor(band, sampleRate);
  for (let i = 0; i < freqAxis.length; i++) {
    let sum = 0;
    for (const c of stages) sum += magnitudeDb(c, freqAxis[i], sampleRate);
    out[i] = sum;
  }
  return out;
}

/** Every band that is on, cascaded (dB sum). */
export function sampleCurveDb(
  bands: readonly BandCurveState[],
  freqAxis: readonly number[],
  sampleRate: number,
): Float32Array {
  const stages = bands.filter((b) => b.on).flatMap((b) => stagesFor(b, sampleRate));
  const out = new Float32Array(freqAxis.length);
  for (let i = 0; i < freqAxis.length; i++) {
    let sum = 0;
    for (const c of stages) sum += magnitudeDb(c, freqAxis[i], sampleRate);
    out[i] = sum;
  }
  return out;
}
