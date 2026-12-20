// Pinch from a node on ZeroEQ's graph: the band's Q (or an HP / LP's slope) from the change in the
// two fingers' distance. Pinching in (fingers closer) makes the band sharper, spreading it wider,
// the way the plugin's wheel steps Q and the slope.

import { Q, SLOPE_VALUES_DB } from './bands';

/** The distance change (px) the fingers must make before the pinch starts changing anything. */
export const PINCH_DEAD_PX = 4;

/** An HP / LP's slope moves one step for each change of the distance by this ratio. */
export const PINCH_SLOPE_STEP_RATIO = 1.4;

/** How far (px) from the two fingers' midpoint a node may be when neither finger is on it. */
export const PINCH_PICK_RADIUS_PX = 56;

/**
 * Q after a pinch. In proportion to the distance: half the spacing, twice the Q; twice the spacing,
 * half the Q. Kept within the band's Q range.
 */
export function pinchedQ(startQ: number, startDistance: number, distance: number): number {
  if (!(startDistance > 0) || !(distance > 0)) return clampQ(startQ);
  return clampQ((startQ * startDistance) / distance);
}

/**
 * An HP / LP's slope index (into SLOPE_VALUES_DB) after a pinch: one step per
 * PINCH_SLOPE_STEP_RATIO change of the distance. Closer is steeper (a higher index).
 */
export function pinchedSlopeIndex(
  startIndex: number,
  startDistance: number,
  distance: number,
): number {
  const last = SLOPE_VALUES_DB.length - 1;
  if (!(startDistance > 0) || !(distance > 0)) return clampIndex(startIndex, last);
  const steps = Math.round(Math.log(startDistance / distance) / Math.log(PINCH_SLOPE_STEP_RATIO));
  return clampIndex(startIndex + steps, last);
}

function clampQ(q: number): number {
  return Math.min(Q.max, Math.max(Q.min, Number.isFinite(q) ? q : Q.min));
}

function clampIndex(i: number, last: number): number {
  return Math.min(last, Math.max(0, Math.round(i)));
}
