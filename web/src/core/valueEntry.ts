// Reading text typed into a value box (docs/05 "数値入力"). A connected plugin reads the text itself
// (the param.parseText command, in the format of its own readouts); these helpers are for what the
// phone reads on its own: numbers for its local conversions (fxMeta, 0-100 panel values, Synth81Z
// frequencies) and the Demo Mode stand-in for a plugin's reading.

/**
 * A number with an optional "k" (x1000) and a unit after it ("-6", "4k", "4.0k Hz", "250 ms").
 * Anything else after the number ("1/8", "3 4") is not a number. The same rules as the iPlug2
 * adapter's parseNumber.
 */
export function parseEntryNumber(text: string): number | null {
  const m = /^\s*([+-]?(?:\d+\.?\d*|\.\d+))\s*([kK])?([\p{L}%\s]*)$/u.exec(text);
  if (!m) return null;
  const v = Number(m[1]) * (m[2] ? 1000 : 1);
  return Number.isFinite(v) ? v : null;
}

/** The number a readout starts with ("4.0k Hz" -> 4000, "+3" -> 3, "-0.5 dB" -> -0.5), or null. */
export function readoutNumber(text: string): number | null {
  const m = /^\s*([+-]?(?:\d+\.?\d*|\.\d+))\s*([kK])?/.exec(text);
  if (!m) return null;
  const v = Number(m[1]) * (m[2] ? 1000 : 1);
  return Number.isFinite(v) ? v : null;
}

const SAMPLES = 1000;

/**
 * Demo Mode's stand-in for a plugin reading typed text: the normalized value whose readout says
 * what was typed, found by looking at the readouts (`format`) across the range. A label (any case)
 * picks the middle of the positions showing it; a number picks where the readouts' numbers cross it.
 * null when nothing matches.
 */
export function parseTextByReadout(text: string, format: (norm: number) => string): number | null {
  const t = text.trim();
  if (t === '') return null;
  const lower = t.toLowerCase();
  const norms = Array.from({ length: SAMPLES + 1 }, (_, i) => i / SAMPLES);
  const texts = norms.map(format);

  const same = norms.filter((_, i) => texts[i].trim().toLowerCase() === lower);
  if (same.length > 0 && readoutNumber(t) === null) {
    return (same[0] + same[same.length - 1]) / 2;
  }

  const v = parseEntryNumber(t);
  if (v === null) return same.length > 0 ? (same[0] + same[same.length - 1]) / 2 : null;
  const numbers = texts.map(readoutNumber);
  let best = -1;
  for (let i = 0; i < numbers.length; i++) {
    const n = numbers[i];
    if (n === null) continue;
    if (best < 0 || Math.abs(n - v) < Math.abs((numbers[best] as number) - v)) best = i;
  }
  if (best < 0) return null;
  const at = (n: number) => readoutNumber(format(n));
  // The edge between a value showing the typed number (inside) and one that does not (outside).
  const edge = (inside: number, outside: number) => {
    let a = inside;
    let b = outside;
    for (let k = 0; k < 40; k++) {
      const mid = (a + b) / 2;
      if (at(mid) === v) a = mid;
      else b = mid;
    }
    return a;
  };
  // Readouts showing exactly the typed number: the middle of those values (5 Hz is the middle of
  // what shows "5.00 Hz", not where 4.995 starts rounding up).
  if (numbers[best] === v) {
    let i = best;
    let k = best;
    while (i > 0 && numbers[i - 1] === v) i--;
    while (k < SAMPLES && numbers[k + 1] === v) k++;
    const start = i > 0 ? edge(norms[i], norms[i - 1]) : 0;
    const end = k < SAMPLES ? edge(norms[k], norms[k + 1]) : 1;
    return (start + end) / 2;
  }
  // Else narrow down between the best sample and the neighbour on the other side of the number.
  for (const j of [best - 1, best + 1]) {
    const nj = numbers[j];
    const nb = numbers[best] as number;
    if (j < 0 || j > SAMPLES || nj === null || nj === undefined) continue;
    if ((nb - v) * (nj - v) > 0) continue;
    const lo0 = norms[Math.min(best, j)];
    const hi0 = norms[Math.max(best, j)];
    const rising = (at(hi0) ?? 0) >= (at(lo0) ?? 0);
    let lo = lo0;
    let hi = hi0;
    for (let k = 0; k < 40; k++) {
      const mid = (lo + hi) / 2;
      const m = at(mid) ?? v;
      if (rising ? m >= v : m <= v) hi = mid;
      else lo = mid;
    }
    // A narrow run showing the number itself (between two samples): its middle.
    return at(hi) === v ? (hi + edge(hi, hi0)) / 2 : hi;
  }
  return norms[best];
}
