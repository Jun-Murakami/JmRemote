// ZeroComp's parameter curves (PluginProcessor::createParameterLayout) and its static curve and
// auto makeup (Compressor / App.tsx), kept free of React for the tests.

import type { FaderMark, SliderMark } from '../../core';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const finite = (v: number, fallback: number) => (Number.isFinite(v) ? v : fallback);

/** A linear range. */
export function linear(min: number, max: number) {
  return {
    min,
    max,
    fromNorm: (n: number) => min + clamp(finite(n, 0), 0, 1) * (max - min),
    toNorm: (v: number) => (clamp(finite(v, min), min, max) - min) / (max - min),
  };
}

/** A log range (the plugin's makeLogRange: a · (b/a)^t). */
export function logRange(min: number, max: number) {
  const span = Math.log(max / min);
  return {
    min,
    max,
    fromNorm: (n: number) => min * Math.exp(clamp(finite(n, 0), 0, 1) * span),
    toNorm: (v: number) => Math.log(clamp(finite(v, min), min, max) / min) / span,
  };
}

export const THRESHOLD = linear(-80, 0);
export const RATIO = logRange(1, 100);
export const OUTPUT = linear(-24, 24);
export const KNEE = linear(0, 24);
export const ATTACK = logRange(0.1, 500);
export const RELEASE = logRange(0.1, 2000);
export const SC_FREQ = logRange(10, 24000);
/** The side-chain HPF is off at its lowest frequency, the LPF at its highest. */
export const SC_HPF_OFF_HZ = 10;
export const SC_LPF_OFF_HZ = 24000;
export const SC_SLOPES = ['6', '12', '18', '24'] as const;
export const MODES = ['VCA', 'Opto', 'FET', 'Vari-Mu'] as const;

/** Fader marks of ParameterFader (positions 0 = bottom, 1 = top). Ratio is drawn upside down. */
export const THRESHOLD_MARKS: readonly FaderMark[] = [0, -12, -24, -40, -60, -80].map((db) => ({
  pos: THRESHOLD.toNorm(db),
  label: String(db),
}));
export const RATIO_MARKS: readonly FaderMark[] = [
  [1, '1'],
  [2, '2'],
  [4, '4'],
  [8, '8'],
  [20, '20'],
  [100, '∞'],
].map(([r, label]) => ({ pos: 1 - RATIO.toNorm(r as number), label: label as string }));
export const OUTPUT_MARKS: readonly FaderMark[] = [24, 12, 6, 0, -6, -12, -24].map((db) => ({
  pos: OUTPUT.toNorm(db),
  label: db > 0 ? `+${db}` : String(db),
}));

const sliderMarks = (range: { toNorm: (v: number) => number }, marks: [number, string][]) =>
  marks.map(([v, label]) => ({ pos: range.toNorm(v), label }));
export const KNEE_MARKS: readonly SliderMark[] = sliderMarks(KNEE, [
  [0, '0'],
  [6, '6'],
  [12, '12'],
  [18, '18'],
  [24, '24'],
]);
export const ATTACK_MARKS: readonly SliderMark[] = sliderMarks(ATTACK, [
  [0.1, '0.1'],
  [1, '1'],
  [10, '10'],
  [100, '100'],
]);
export const RELEASE_MARKS: readonly SliderMark[] = sliderMarks(RELEASE, [
  [0.1, '0.1'],
  [1, '1'],
  [10, '10'],
  [100, '100'],
  [1000, '1k'],
]);
export const SC_HPF_MARKS: readonly SliderMark[] = sliderMarks(SC_FREQ, [
  [10, 'OFF'],
  [100, '100'],
  [1000, '1k'],
]);
export const SC_LPF_MARKS: readonly SliderMark[] = sliderMarks(SC_FREQ, [
  [10, '10'],
  [1000, '1k'],
  [24000, 'OFF'],
]);

export function formatDb(v: number): string {
  return v.toFixed(1);
}

export function formatRatio(r: number): string {
  return r >= 10 ? r.toFixed(0) : r.toFixed(1);
}

/** Attack / release as the plugin: 0.25, 2.5, 10, 250. */
export function formatMs(ms: number): string {
  if (ms < 1) return ms.toFixed(2);
  if (ms < 10) return ms.toFixed(1);
  return String(Math.round(ms));
}

/** Side-chain filter frequency: "OFF" at the end of its range, otherwise plain Hz (one decimal). */
export function formatScHz(hz: number, off: boolean): string {
  if (off) return 'OFF';
  const r = Math.round(hz * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

/** A typed number, or null. `negate`: a range all at or below zero takes "6" as -6. */
export function parseNumber(text: string, negate = false): number | null {
  const cleaned = text.trim().replace(/[^0-9eE+\-.]/g, '');
  if (cleaned === '' || cleaned === '-' || cleaned === '+') return null;
  const n = Number.parseFloat(cleaned);
  if (!Number.isFinite(n)) return null;
  return negate && n > 0 ? -n : n;
}

/** Typed side-chain frequency ("off" or a number), clamped to the range. */
export function parseScHz(text: string, kind: 'hpf' | 'lpf'): number | null {
  if (/off/i.test(text)) return kind === 'hpf' ? SC_HPF_OFF_HZ : SC_LPF_OFF_HZ;
  const n = parseNumber(text);
  return n === null ? null : clamp(n, SC_FREQ.min, SC_FREQ.max);
}

/**
 * The side-chain filters cannot cross (HPF ≤ LPF). A filter that is off sets no limit on the
 * other one.
 */
export function clampScHz(kind: 'hpf' | 'lpf', hz: number, otherHz: number): number {
  if (kind === 'hpf') {
    return otherHz >= SC_LPF_OFF_HZ ? hz : Math.min(hz, otherHz);
  }
  return otherHz <= SC_HPF_OFF_HZ ? hz : Math.max(hz, otherHz);
}

/** Static curve with soft knee (Giannoulis / Massberg / Reiss 2012), output dB for input dB. */
export function compressorOutputDb(
  inDb: number,
  thresholdDb: number,
  ratio: number,
  kneeDb: number,
): number {
  const slope = 1 - 1 / Math.max(1, ratio);
  if (kneeDb <= 0) return inDb <= thresholdDb ? inDb : inDb - slope * (inDb - thresholdDb);
  const half = kneeDb / 2;
  const diff = inDb - thresholdDb;
  if (diff < -half) return inDb;
  if (diff > half) return inDb - slope * diff;
  const x = diff + half;
  return inDb - (slope * x * x) / (2 * kneeDb);
}

/** Auto makeup (half compensation, as the DSP): -threshold · (1 - 1/ratio) / 2. */
export function autoMakeupDb(thresholdDb: number, ratio: number): number {
  return Math.max(0, -thresholdDb * (1 - 1 / Math.max(1, ratio)) * 0.5);
}
