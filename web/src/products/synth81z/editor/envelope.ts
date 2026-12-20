// An operator's envelope as the plugin draws it (Synth81Z webui components/tx81z/egShape.ts):
// AR / D1R / D2R / RR are rates (higher = faster), D1L the level D1R falls to. Each rate becomes a
// segment length on a fixed time window; a drag on a point changes the rate(s) behind it.

export interface EgValues {
  attackRate: number; // 0-31
  decay1Rate: number; // 0-31
  decay1Level: number; // 0-15
  decay2Rate: number; // 0-31
  releaseRate: number; // 1-15
}

export type EgHandle = 'attack' | 'decay1' | 'decay2' | 'release';
export const EG_HANDLES: readonly EgHandle[] = ['attack', 'decay1', 'decay2', 'release'];

export const EG_RANGES = {
  attackRate: { min: 0, max: 31 },
  decay1Rate: { min: 0, max: 31 },
  decay1Level: { min: 0, max: 15 },
  decay2Rate: { min: 0, max: 31 },
  releaseRate: { min: 1, max: 15 },
} as const;

/** The values each handle moves. */
export const HANDLE_KEYS: Record<EgHandle, readonly (keyof EgValues)[]> = {
  attack: ['attackRate'],
  decay1: ['decay1Rate', 'decay1Level'],
  decay2: ['decay2Rate'],
  release: ['releaseRate'],
};

/** The point each handle sits on (buildEgPoints' index). */
export const HANDLE_POINT: Record<EgHandle, number> = {
  attack: 1,
  decay1: 2,
  decay2: 3,
  release: 4,
};

const TIME_FLOOR = 0.02;

function rateToTime(rate: number, range: { min: number; max: number }): number {
  const span = range.max - range.min;
  const clamped = Math.min(Math.max(rate, range.min), range.max);
  const u = span <= 0 ? 0 : (range.max - clamped) / span;
  return TIME_FLOOR + (1 - TIME_FLOOR) * u * u;
}

const decay2Time = (rate: number) => rateToTime(Math.max(rate, 1), EG_RANGES.decay2Rate);

const TIME_WINDOW =
  rateToTime(EG_RANGES.attackRate.min, EG_RANGES.attackRate) +
  rateToTime(EG_RANGES.decay1Rate.min, EG_RANGES.decay1Rate) +
  decay2Time(0) / 2 +
  rateToTime(EG_RANGES.releaseRate.min, EG_RANGES.releaseRate);

/** The envelope's corners, x and y in 0..1: start, peak, D1L, key off, end. */
export function buildEgPoints(v: EgValues): { x: number; y: number }[] {
  const t1 = rateToTime(v.attackRate, EG_RANGES.attackRate);
  const t2 = t1 + rateToTime(v.decay1Rate, EG_RANGES.decay1Rate);
  const t3 = t2 + decay2Time(v.decay2Rate) / 2;
  const t4 = t3 + rateToTime(v.releaseRate, EG_RANGES.releaseRate);
  const d1 = Math.min(Math.max(v.decay1Level, 0), 15) / 15;
  // D2R 0 holds the D1L level until key off; otherwise the level halves on the way.
  const keyOff = v.decay2Rate === 0 ? d1 : d1 / 2;
  const x = (t: number) => t / TIME_WINDOW;
  return [
    { x: 0, y: 0 },
    { x: x(t1), y: 1 },
    { x: x(t2), y: d1 },
    { x: x(t3), y: keyOff },
    { x: x(t4), y: 0 },
  ];
}

const clampRound = (v: number, r: { min: number; max: number }) =>
  Math.min(Math.max(Math.round(v), r.min), r.max);

/**
 * A drag of `dx` / `dy` (fractions of the graph's width / height, down positive) from `base`:
 * right makes a segment longer (a slower rate), D1L follows the vertical move.
 */
export function applyEgDrag(
  base: EgValues,
  handle: EgHandle,
  dx: number,
  dy: number,
): Partial<EgValues> {
  const rate = (key: 'attackRate' | 'decay1Rate' | 'decay2Rate' | 'releaseRate') => {
    const r = EG_RANGES[key];
    return clampRound(base[key] - dx * (r.max - r.min), r);
  };
  switch (handle) {
    case 'attack':
      return { attackRate: rate('attackRate') };
    case 'decay1':
      return {
        decay1Rate: rate('decay1Rate'),
        decay1Level: clampRound(base.decay1Level - dy * 15, EG_RANGES.decay1Level),
      };
    case 'decay2':
      return { decay2Rate: rate('decay2Rate') };
    case 'release':
      return { releaseRate: rate('releaseRate') };
  }
}
