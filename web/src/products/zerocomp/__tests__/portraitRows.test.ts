// The two rows over ZeroComp's controls on a phone held upright.

import { describe, expect, it } from 'vitest';
import { ZERO_METER_BARS_TOP } from '../../../core';
import { GAP, portraitRows } from '../portraitRows';

/** The rows' whole heights: with the caption and Makeup, with the labels and the mode button. */
const rowsOf = (width: number, height: number) => {
  const p = portraitRows(width, height);
  return [p.rail1 + 20 + 16 + 34, p.rail2 + ZERO_METER_BARS_TOP + 30];
};

describe('ZeroComp portrait rows', () => {
  it('keeps the least heights when the screen leaves less', () => {
    // 390 px wide phone: the compact rows took 163 and 168 px, the least is 1.2 times that.
    expect(rowsOf(342, 0)).toEqual([196, 202]);
    expect(portraitRows(342, 0).minHeight).toBe(196 + GAP + 202);
    expect(rowsOf(342, 300)).toEqual([196, 202]);
  });

  it('shares the height half and half', () => {
    expect(rowsOf(342, 508)).toEqual([250, 250]);
    for (const width of [272, 327, 342, 382, 540]) {
      for (let height = 380; height <= 900; height += 7) {
        const { minHeight, minRow1, minRow2 } = portraitRows(width, height);
        const [row1, row2] = rowsOf(width, height);
        expect(row1 + GAP + row2).toBe(Math.max(height, minHeight));
        expect(row1).toBeGreaterThanOrEqual(minRow1);
        expect(row2).toBeGreaterThanOrEqual(minRow2);
        if (height >= 2 * Math.max(minRow1, minRow2) + GAP + 1) {
          expect(Math.abs(row1 - row2)).toBeLessThanOrEqual(1);
        }
      }
    }
  });
});
