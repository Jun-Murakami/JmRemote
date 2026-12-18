// ZeroEQ's eleven bands and its parameter curves (the plugin's BandDefs.ts, ParameterIDs.h and
// PluginProcessor::createParameterLayout), kept free of React for the tests. The band types are
// fixed per band: [HPF, HPF, LowShelf, Bell ×6, HighShelf, LPF], low to high.

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const finite = (v: number, fallback: number) => (Number.isFinite(v) ? v : fallback);

export type BandType = 'HighPass' | 'LowShelf' | 'Bell' | 'HighShelf' | 'LowPass';

export const SLOPE_VALUES_DB = [6, 12, 18, 24, 36, 48] as const;

export interface BandDef {
  index: number;
  type: BandType;
  color: string;
  defaultHz: number;
  defaultQ: number;
  /** Choice index into SLOPE_VALUES_DB (HP / LP only). */
  defaultSlopeIdx: number;
  defaultOn: boolean;
  /** HP / LP: a slope choice instead of Q, and the gain knob sets the resonance. */
  isSlopeType: boolean;
}

const def = (
  index: number,
  type: BandType,
  color: string,
  defaultHz: number,
  defaultQ: number,
  defaultOn: boolean,
): BandDef => ({
  index,
  type,
  color,
  defaultHz,
  defaultQ,
  defaultSlopeIdx: 2,
  defaultOn,
  isSlopeType: type === 'HighPass' || type === 'LowPass',
});

/** The plugin's shelf / pass Q (0.707f there, not exactly 1/√2). */
const Q_0707 = 707 / 1000;

export const BANDS: readonly BandDef[] = [
  def(0, 'HighPass', '#B22A5A', 30, Q_0707, false),
  def(1, 'HighPass', '#C42D2B', 60, Q_0707, false),
  def(2, 'LowShelf', '#E07A1F', 120, Q_0707, true),
  def(3, 'Bell', '#E8C62A', 250, 1.0, true),
  def(4, 'Bell', '#98C43A', 500, 1.0, true),
  def(5, 'Bell', '#4CA341', 1000, 1.0, true),
  def(6, 'Bell', '#5BB2E3', 2000, 1.0, true),
  def(7, 'Bell', '#1C52E6', 4000, 1.0, true),
  def(8, 'Bell', '#3F2FB3', 8000, 1.0, true),
  def(9, 'HighShelf', '#9C4A9C', 12000, Q_0707, true),
  def(10, 'LowPass', '#D0478F', 18000, Q_0707, false),
];

export const bandParamId = {
  on: (i: number) => `BAND${i}_ON`,
  freq: (i: number) => `BAND${i}_FREQ`,
  gain: (i: number) => `BAND${i}_GAIN`,
  q: (i: number) => `BAND${i}_Q`,
  slope: (i: number) => `BAND${i}_SLOPE`,
};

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

export const FREQ = logRange(20, 20000);
export const GAIN = linear(-32, 32);
export const Q = logRange(0.1, 18);
export const OUTPUT = linear(-24, 24);

/** EQ_DB_RANGE choices: the graph's ±dB span. */
export const EQ_DB_RANGES = [3, 6, 12, 24, 32] as const;
export const EQ_DB_RANGE_DEFAULT_IDX = 2;
/** ANALYZER_MODE: Off, Pre, Post, Pre+Post. The Spectrum button toggles Off / Pre+Post. */
export const ANALYZER_MODES = ['Off', 'Pre', 'Post', 'Pre+Post'] as const;

/** An enum parameter's normalized value → index (JUCE choice: index / (count - 1)). */
export function choiceIndex(norm: number, count: number): number {
  return clamp(Math.round(clamp(finite(norm, 0), 0, 1) * (count - 1)), 0, count - 1);
}

export function choiceNorm(index: number, count: number): number {
  return count > 1 ? clamp(index, 0, count - 1) / (count - 1) : 0;
}

// ---- number formats (numberFormat.ts) ----

export const formatHz = (hz: number): string => `${Math.round(hz)}`;
export const parseHz = (s: string): number | null => {
  const m = s
    .trim()
    .toLowerCase()
    .match(/^(\d+(?:\.\d+)?)\s*(k)?\s*(hz)?$/);
  if (!m) return null;
  const n = Number.parseFloat(m[1]);
  if (!Number.isFinite(n)) return null;
  return m[2] ? n * 1000 : n;
};

export const formatGain = (db: number): string => {
  if (Math.abs(db) < 0.05) return '0.0';
  return (db >= 0 ? '+' : '') + db.toFixed(1);
};
export const parseNumber = (s: string): number | null => {
  const n = Number.parseFloat(s.trim().replace(/\s*(db|hz)\s*$/i, ''));
  return Number.isFinite(n) ? n : null;
};

export const formatQ = (q: number): string => (q < 10 ? q.toFixed(2) : q.toFixed(1));

export const formatDb = (db: number): string => (Math.abs(db) < 0.05 ? '0.0' : db.toFixed(1));

// ---- HP / LP: slope stages and resonance (BandDefs.ts) ----

/** The gain knob of an HP / LP: a multiplier on every Butterworth stage's Q (0 dB = flat). */
export const resonanceScaleFromGainDb = (gainDb: number): number => 10 ** (gainDb / 20);

export const slopeToOrder = (slopeDb: number): number => {
  switch (slopeDb) {
    case 6:
      return 1;
    case 12:
      return 2;
    case 18:
      return 3;
    case 24:
      return 4;
    case 36:
      return 6;
    case 48:
      return 8;
    default:
      return 2;
  }
};

/** Q of each biquad of an n-th order Butterworth: 1 / (2·sin((2k-1)π/(2n))), k = 1..⌊n/2⌋. */
export const butterworthBiquadQs = (order: number): number[] => {
  const pairs = Math.floor(order / 2);
  const qs: number[] = [];
  for (let k = 1; k <= pairs; k++) {
    qs.push(1 / (2 * Math.sin(((2 * k - 1) * Math.PI) / (2 * order))));
  }
  return qs;
};

export function slopeStagesFor(slopeDb: number): { biquadQs: number[]; has1stOrder: boolean } {
  const order = slopeToOrder(slopeDb);
  return { biquadQs: butterworthBiquadQs(order), has1stOrder: order % 2 === 1 };
}
