// Normalized-value conventions shared by views and demos. On the wire every parameter is a
// normalized value in [0, 1] (docs/02-protocol.md); these map it to on/off and to choice indices
// the way the plugin frameworks do (JUCE AudioParameterBool / AudioParameterChoice).

/**
 * The parameter a plugin's bypass is, under the same id in every product (docs/04). The hub lists
 * its value as `bypassed`, so the phone can show and switch it without opening the plugin.
 */
export const BYPASS_PARAM_ID = 'BYPASS';

/** A bool parameter is on from 0.5 up. */
export function isOn(norm: number): boolean {
  return norm >= 0.5;
}

/** Index of the choice a normalized value selects, for `count` choices (index / (count - 1)). */
export function enumIndex(norm: number, count: number): number {
  if (count <= 1 || !Number.isFinite(norm)) return 0;
  const clamped = Math.min(1, Math.max(0, norm));
  return Math.round(clamped * (count - 1));
}

/** Normalized value of choice `index` out of `count`. */
export function enumNorm(index: number, count: number): number {
  if (count <= 1) return 0;
  return Math.min(1, Math.max(0, index / (count - 1)));
}
