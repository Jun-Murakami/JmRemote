// ZeroGate's parameter curves (PluginProcessor::createParameterLayout) and its static curve
// (dsp/Gate.cpp, RatioGraph.tsx), kept free of React for the tests. The side-chain filters are
// ZeroComp's (the same parameters and ranges).

import type { FaderMark, MeterScale, SliderMark, ZeroMeterRange } from '../../core';
import { linear, logRange, parseNumber } from '../zerocomp/params';

export const MODES = ['Gate', 'Duck'] as const;
/** The threshold's lowest value: the gate does nothing. */
export const THRESHOLD_OFF_DB = -80;
export const THRESHOLD = linear(THRESHOLD_OFF_DB, 0);
export const RATIO = logRange(1, 100);
export const RANGE = linear(-80, 0);
export const HYSTERESIS = linear(0, 24);
export const KNEE = linear(0, 24);
export const ATTACK = logRange(0.01, 500);
export const HOLD = logRange(1, 2000);
export const RELEASE = logRange(1, 4000);
export const OUTPUT = linear(-24, 24);
export const RATIO_DEFAULT = 4;

/** Threshold, meters, curve and waveform share one linear scale: a height is the same dB in all. */
export const LEVEL_SCALE: MeterScale = { minDb: -80, maxDb: 0, midDb: -40 };
export const METER_RANGE: ZeroMeterRange = {
  level: LEVEL_SCALE,
  levelMarks: [-10, -20, -30, -40, -50, -60, -70],
  levelStops: [0.85, 0.925], // cyan up to -12 dB, yellow at -6 dB
  grMaxDb: 80,
  grMarks: [10, 20, 30, 40, 50, 60, 70],
};

/** Fader marks (positions 0 = bottom, 1 = top). Ratio is drawn upside down. */
export const THRESHOLD_MARKS: readonly FaderMark[] = [0, -12, -24, -40, -60, -80].map((db) => ({
  pos: THRESHOLD.toNorm(db),
  label: db === THRESHOLD_OFF_DB ? 'OFF' : String(db),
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

const sliderMarks = (range: { toNorm: (v: number) => number }, values: readonly number[]) =>
  values.map((v): SliderMark => ({ pos: range.toNorm(v), label: v === 1000 ? '1k' : String(v) }));
export const RANGE_MARKS = sliderMarks(RANGE, [-80, -60, -40, -20, 0]);
export const HYSTERESIS_MARKS = sliderMarks(HYSTERESIS, [0, 6, 12, 18, 24]);
export const KNEE_MARKS = sliderMarks(KNEE, [0, 6, 12, 18, 24]);
export const ATTACK_MARKS = sliderMarks(ATTACK, [0.01, 0.1, 1, 10, 100]);
export const HOLD_MARKS = sliderMarks(HOLD, [1, 10, 100, 1000]);
export const RELEASE_MARKS = sliderMarks(RELEASE, [1, 10, 100, 1000]);

export function formatThreshold(db: number): string {
  return db <= THRESHOLD_OFF_DB ? 'OFF' : db.toFixed(1);
}

/** Typed threshold: "off" or a number ("30" is -30). */
export function parseThreshold(text: string): number | null {
  return /off/i.test(text) ? THRESHOLD_OFF_DB : parseNumber(text, true);
}

/** The top of the range reads as infinite. */
export function formatRatio(r: number): string {
  if (r >= 99.95) return '∞';
  return r >= 10 ? r.toFixed(0) : r.toFixed(1);
}

/** Typed ratio: "4", "4:1", "∞" or "inf". */
export function parseRatio(text: string): number | null {
  if (/∞|inf/i.test(text)) return RATIO.max;
  return parseNumber(text.split(':')[0] ?? text);
}

/** Times as the plugin: 0.25, 2.5, 10, 250 (the digits are chosen after rounding). */
export function formatMs(ms: number): string {
  if (ms < 0.995) return ms.toFixed(2);
  if (ms < 9.95) return ms.toFixed(1);
  return String(Math.round(ms));
}

export interface GateCurve {
  duck: boolean;
  thresholdDb: number;
  ratio: number;
  /** The most it turns down, 0 or below. */
  rangeDb: number;
  kneeDb: number;
}

/**
 * Reduction (dB, 0 or more) of the static curve for a level. A gate counts from the threshold
 * down, a ducker from it up. The knee lies on that side only, so nothing is left of the reduction
 * where the gate opens.
 */
export function gateReductionDb(levelDb: number, p: GateCurve): number {
  if (p.thresholdDb <= THRESHOLD_OFF_DB) return 0;
  const distance = p.duck ? levelDb - p.thresholdDb : p.thresholdDb - levelDb;
  if (!(distance > 0)) return 0;
  const slope = Math.max(1, p.ratio) - 1;
  const reduction =
    distance < p.kneeDb
      ? (slope * distance * distance) / (2 * p.kneeDb)
      : slope * (distance - p.kneeDb / 2);
  return Math.min(reduction, Math.max(0, -p.rangeDb));
}

/**
 * Output (dB) of the dot on the graph: always on one of its lines, the 1:1 line while the gate is
 * open and the curve while it turns down. The level minus the real reduction would leave them: the
 * reduction lags behind the level (attack, hold, release), and it is the most of an audio block, so
 * the moment a gate opens a loud level comes with the reduction of a closed gate. The real reduction
 * only chooses the nearer line.
 */
export function gateDotDb(levelDb: number, grDb: number, p: GateCurve): number {
  const reduction = gateReductionDb(levelDb, p);
  return grDb < reduction / 2 ? levelDb : levelDb - reduction;
}
