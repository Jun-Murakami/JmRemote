import { describe, expect, it } from 'vitest';
import { Q, SLOPE_VALUES_DB } from '../bands';
import { PINCH_SLOPE_STEP_RATIO, pinchedQ, pinchedSlopeIndex } from '../pinch';

describe('pinch from a node: Q', () => {
  it('follows the distance: half the spacing twice the Q, twice the spacing half the Q', () => {
    expect(pinchedQ(1, 100, 100)).toBeCloseTo(1);
    expect(pinchedQ(1, 100, 50)).toBeCloseTo(2);
    expect(pinchedQ(1, 100, 200)).toBeCloseTo(0.5);
    expect(pinchedQ(0.71, 120, 80)).toBeCloseTo(0.71 * 1.5);
  });

  it('stays within the band Q range and survives a zero distance', () => {
    expect(pinchedQ(10, 200, 10)).toBe(Q.max);
    expect(pinchedQ(0.2, 10, 200)).toBe(Q.min);
    expect(pinchedQ(1.5, 100, 0)).toBe(1.5);
    expect(pinchedQ(1.5, 0, 100)).toBe(1.5);
  });
});

describe('pinch from a node: HP / LP slope', () => {
  it('steps once per ratio change, closer is steeper', () => {
    expect(pinchedSlopeIndex(2, 100, 100)).toBe(2);
    expect(pinchedSlopeIndex(2, 100, 100 / PINCH_SLOPE_STEP_RATIO)).toBe(3);
    expect(pinchedSlopeIndex(2, 100, 100 * PINCH_SLOPE_STEP_RATIO)).toBe(1);
    expect(pinchedSlopeIndex(2, 100, 100 / PINCH_SLOPE_STEP_RATIO ** 2)).toBe(4);
    // Small changes (less than half a step) stay on the same slope.
    expect(pinchedSlopeIndex(2, 100, 90)).toBe(2);
  });

  it('stays within the slope choices', () => {
    const last = SLOPE_VALUES_DB.length - 1;
    expect(pinchedSlopeIndex(4, 300, 10)).toBe(last);
    expect(pinchedSlopeIndex(1, 10, 300)).toBe(0);
  });
});
