// An operator's frequency as the TX81Z shows it, after the plugin (Synth81Z webui
// components/tx81z/freqReadout.ts and freqEntry.ts): a ratio ("1.00", from COARSE and FINE) or,
// in Fixed mode, a frequency in Hz (from RANGE, COARSE's upper bits and FINE). The frequency box
// steps through the values the hardware can make and writes COARSE and FINE together.
import { parseEntryNumber } from '../../../core';

/** COARSE 0..63 → [the multiple field, the coarse detune] (OPZ register layout). */
const COARSE_TABLE: readonly (readonly [number, number])[] = [
  [0, 0],
  [0, 1],
  [0, 2],
  [0, 3],
  [1, 0],
  [1, 1],
  [1, 2],
  [1, 3],
  [2, 0],
  [2, 1],
  [3, 0],
  [2, 2],
  [2, 3],
  [4, 0],
  [3, 1],
  [3, 2],
  [5, 0],
  [3, 3],
  [4, 1],
  [6, 0],
  [4, 2],
  [4, 3],
  [7, 0],
  [5, 1],
  [5, 2],
  [8, 0],
  [6, 1],
  [5, 3],
  [9, 0],
  [6, 2],
  [7, 1],
  [10, 0],
  [6, 3],
  [7, 2],
  [11, 0],
  [8, 1],
  [12, 0],
  [7, 3],
  [8, 2],
  [9, 1],
  [13, 0],
  [8, 3],
  [14, 0],
  [9, 2],
  [10, 1],
  [15, 0],
  [11, 1],
  [9, 3],
  [10, 2],
  [12, 1],
  [11, 2],
  [10, 3],
  [13, 1],
  [12, 2],
  [11, 3],
  [14, 1],
  [13, 2],
  [12, 3],
  [15, 1],
  [14, 2],
  [13, 3],
  [15, 2],
  [14, 3],
  [15, 3],
];

/** The ratio the TX81Z displays for each COARSE value (× 100). */
const DISPLAY_RATIO_X100: readonly number[] = [
  50, 71, 78, 87, 100, 141, 157, 173, 200, 282, 300, 314, 346, 400, 424, 471, 500, 519, 565, 600,
  628, 692, 700, 707, 785, 800, 848, 865, 900, 942, 989, 1000, 1038, 1099, 1100, 1130, 1200, 1211,
  1256, 1272, 1300, 1384, 1400, 1410, 1413, 1500, 1555, 1557, 1570, 1696, 1727, 1730, 1837, 1884,
  1903, 1978, 2041, 2076, 2120, 2198, 2249, 2355, 2422, 2595,
];

export const COARSE_MAX = DISPLAY_RATIO_X100.length - 1;

const clampInt = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : Math.round(v));

const multipleX16 = (field: number) => (field === 0 ? 8 : field * 16);

/** FINE's top for a COARSE value: a ×0.5 multiple has 8 fine steps, the others 16. */
export function fineMaxForCoarse(coarse: number): number {
  return COARSE_TABLE[clampInt(coarse, 0, COARSE_MAX)][0] === 0 ? 7 : 15;
}

export function ratioForCoarseFine(coarse: number, fine: number): number {
  const c = clampInt(coarse, 0, COARSE_MAX);
  const f = clampInt(fine, 0, fineMaxForCoarse(c));
  const base = DISPLAY_RATIO_X100[c] / 100;
  const mx16 = multipleX16(COARSE_TABLE[c][0]);
  return ((mx16 + f) / 16) * (base / (mx16 / 16));
}

/** Fixed mode: RANGE 0..7 shifts, COARSE's upper 4 bits and FINE make the base. */
export function fixedFrequencyHz(range: number, coarse: number, fine: number): number {
  const r = clampInt(range, 0, 7);
  const nibble = clampInt(coarse, 0, 63) >> 2;
  const base = (nibble === 0 ? 8 : nibble << 4) + clampInt(fine, 0, 15);
  return base << r;
}

/** "1.00" (a ratio), "440 Hz" or "1.76 kHz" (Fixed). */
export function formatFreq(fixed: boolean, range: number, coarse: number, fine: number): string {
  if (fixed) {
    const hz = fixedFrequencyHz(range, coarse, fine);
    return hz >= 1000 ? `${(hz / 1000).toFixed(2)} kHz` : `${hz} Hz`;
  }
  return ratioForCoarseFine(coarse, fine).toFixed(2);
}

// ---- stepping through the values the hardware can make -----------------------------------------

export interface FreqCandidate {
  value: number;
  coarse: number;
  fine: number;
}

function buildRatioCandidates(): readonly FreqCandidate[] {
  const byKey = new Map<number, FreqCandidate>();
  for (let coarse = 0; coarse <= COARSE_MAX; coarse++) {
    for (let fine = 0; fine <= fineMaxForCoarse(coarse); fine++) {
      const value = ratioForCoarseFine(coarse, fine);
      const key = Math.round(value * 100);
      const prev = byKey.get(key);
      // The same displayed ratio from several settings: prefer FINE 0.
      if (prev === undefined || (prev.fine !== 0 && fine === 0)) {
        byKey.set(key, { value, coarse, fine });
      }
    }
  }
  return [...byKey.values()].sort((a, b) => a.value - b.value);
}

let ratioCache: readonly FreqCandidate[] | undefined;
const fixedCache = new Map<number, readonly FreqCandidate[]>();

function fixedCandidates(range: number): readonly FreqCandidate[] {
  const r = clampInt(range, 0, 7);
  const cached = fixedCache.get(r);
  if (cached) return cached;
  const byHz = new Map<number, FreqCandidate>();
  for (let nibble = 0; nibble <= 15; nibble++) {
    for (let fine = 0; fine <= 15; fine++) {
      const coarse = nibble * 4;
      const value = fixedFrequencyHz(r, coarse, fine);
      const prev = byHz.get(value);
      if (prev === undefined || fine < prev.fine) byHz.set(value, { value, coarse, fine });
    }
  }
  const list = [...byHz.values()].sort((a, b) => a.value - b.value);
  fixedCache.set(r, list);
  return list;
}

/** Every value the operator can take in its mode, in ascending order. */
export function freqCandidates(fixed: boolean, range: number): readonly FreqCandidate[] {
  if (fixed) return fixedCandidates(range);
  ratioCache ??= buildRatioCandidates();
  return ratioCache;
}

/**
 * Typed text → the candidate closest to it (the plugin's parseFreqEntry): a ratio, or Hz when
 * fixed ("440", "1.76k", "440 Hz"). null when it is not a number.
 */
export function parseFreqEntry(cands: readonly FreqCandidate[], text: string): number | null {
  const v = parseEntryNumber(text);
  return v === null ? null : nearestIndex(cands, v);
}

function nearestIndex(cands: readonly FreqCandidate[], target: number): number {
  let best = 0;
  let bestDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < cands.length; i++) {
    const d = Math.abs(cands[i].value - target);
    if (d < bestDist) {
      bestDist = d;
      best = i;
    }
  }
  return best;
}

export interface FreqSetting {
  fixed: boolean;
  range: number;
  coarse: number;
  fine: number;
}

export function currentCandidateIndex(cands: readonly FreqCandidate[], s: FreqSetting): number {
  const value = s.fixed
    ? fixedFrequencyHz(s.range, s.coarse, s.fine)
    : ratioForCoarseFine(s.coarse, s.fine);
  return nearestIndex(cands, value);
}

/**
 * One step from `cur`: `fine` moves to the next value; otherwise a ratio moves to the next whole
 * ratio (0.50 → 1 → 2 …) and a fixed frequency by 16 fine steps.
 */
export function stepCandidateIndex(
  cands: readonly FreqCandidate[],
  cur: number,
  dir: 1 | -1,
  fine: boolean,
  fixed: boolean,
): number {
  const last = cands.length - 1;
  const at = Math.min(Math.max(cur, 0), last);
  if (fine) return Math.min(Math.max(at + dir, 0), last);
  const v = cands[at].value;
  let target: number;
  if (fixed) {
    const unit = cands.length > 1 ? cands[1].value - cands[0].value : 1;
    target = v + dir * 16 * unit;
  } else {
    const c = Math.round(v * 100) / 100;
    if (dir > 0) target = c < 1 ? 1 : Math.floor(c) + 1;
    else target = c <= 1 ? 0.5 : Math.ceil(c) - 1;
  }
  const nearest = nearestIndex(cands, target);
  if (dir > 0) return nearest > at ? nearest : Math.min(at + 1, last);
  return nearest < at ? nearest : Math.max(at - 1, 0);
}

/** COARSE for a candidate: in Fixed mode only COARSE's upper bits count, so keep the lower ones. */
export function resolveCoarse(cand: FreqCandidate, fixed: boolean, currentCoarse: number): number {
  if (fixed && currentCoarse >> 2 === cand.coarse >> 2) return currentCoarse;
  return cand.coarse;
}
