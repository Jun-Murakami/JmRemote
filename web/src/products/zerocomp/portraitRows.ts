import { ZERO_METER_BARS_TOP } from '../../core';

// Portrait: the heights of the two rows over the controls. Row 1 holds THRESHOLD, RATIO and the
// curve (or waveform), row 2 the meters and OUTPUT. Both have a least height, and share what the
// screen leaves half and half.

export const FADER_COLUMN = 60;
export const GAP = 8;
/** The curve's caption row, lower than the faders' title and value box beside it; the curve is
 *  higher than the rails by the same idle height. */
export const PORTRAIT_CAPTION = 20;
export const PORTRAIT_VISUAL_EXTRA = 16;
/** Under the curve: the Makeup button (26 px) and the space over it. */
const BELOW_VISUAL = 34;
/** Under the meters' bars: the mode button (26 px) and the space over it. */
const BELOW_BARS = 30;

/** What a row is higher than its rails or bars. */
const ROW1_EXTRA = PORTRAIT_CAPTION + PORTRAIT_VISUAL_EXTRA + BELOW_VISUAL;
const ROW2_EXTRA = ZERO_METER_BARS_TOP + BELOW_BARS;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export interface PortraitRows {
  /** The curve's width, and the meters'. */
  visualWidth: number;
  meterWidth: number;
  /** The least height of the whole rows, and of both with the gap between them. */
  minRow1: number;
  minRow2: number;
  minHeight: number;
  /** The faders' rails in row 1; the meters' bars and OUTPUT's rail in row 2. */
  rail1: number;
  rail2: number;
}

/** The rows on an area `width` × `height` px (a height under `minHeight` counts as that). */
export function portraitRows(width: number, height: number): PortraitRows {
  const visualWidth = Math.max(120, width - FADER_COLUMN * 2 - GAP * 2);
  const meterWidth = Math.max(140, width - FADER_COLUMN - GAP);
  // A wider phone gets higher rows; 1.2 times what the rows need at their most compact.
  const minRow1 = Math.round(1.2 * (clamp(Math.round(visualWidth * 0.45), 90, 130) + ROW1_EXTRA));
  const minRow2 = Math.round(1.2 * (clamp(Math.round(meterWidth * 0.32), 80, 110) + ROW2_EXTRA));
  const minHeight = minRow1 + GAP + minRow2;
  const rows = Math.max(height, minHeight) - GAP;
  const row1 = clamp(Math.floor(rows / 2), minRow1, rows - minRow2);
  return {
    visualWidth,
    meterWidth,
    minRow1,
    minRow2,
    minHeight,
    rail1: row1 - ROW1_EXTRA,
    rail2: rows - row1 - ROW2_EXTRA,
  };
}
