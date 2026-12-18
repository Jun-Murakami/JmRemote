import { describe, expect, it } from 'vitest';
import { formatMeterDb, gainToDb, meterUnit } from '../zero/meterScale';

describe('Zero series meter scale', () => {
  it('puts midDb at half height (MixCompare: -60..0 with -24 in the middle)', () => {
    const scale = { minDb: -60, maxDb: 0, midDb: -24 };
    expect(meterUnit(scale, -24)).toBeCloseTo(0.5, 9);
    expect(meterUnit(scale, 0)).toBe(1);
    expect(meterUnit(scale, -60)).toBe(0);
    expect(meterUnit(scale, -90)).toBe(0);
    expect(meterUnit(scale, 6)).toBe(1);
  });

  it('is linear when midDb is the middle of the range (ZeroComp / ZeroLimit: -30..0, -15)', () => {
    const scale = { minDb: -30, maxDb: 0, midDb: -15 };
    expect(meterUnit(scale, -7.5)).toBeCloseTo(0.75, 9);
  });

  it('converts linear gain and formats read-outs', () => {
    expect(gainToDb(1, -60)).toBeCloseTo(0, 9);
    expect(gainToDb(0.5, -60)).toBeCloseTo(-6.0206, 3);
    expect(gainToDb(0, -60)).toBe(-60);
    expect(gainToDb(Number.NaN, -60)).toBe(-60);
    expect(formatMeterDb(-60, -60)).toBe('-∞');
    expect(formatMeterDb(-3.24, -60)).toBe('-3.2');
  });
});
