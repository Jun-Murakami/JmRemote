import { describe, expect, it } from 'vitest';
import { parseEntryNumber, parseTextByReadout, readoutNumber } from '../valueEntry';

describe('value box text', () => {
  it('reads a number with an optional k and unit', () => {
    expect(parseEntryNumber('-6')).toBe(-6);
    expect(parseEntryNumber(' -6 dB ')).toBe(-6);
    expect(parseEntryNumber('+3')).toBe(3);
    expect(parseEntryNumber('.25')).toBe(0.25);
    expect(parseEntryNumber('4k')).toBe(4000);
    expect(parseEntryNumber('4.0k Hz')).toBe(4000);
    expect(parseEntryNumber('50 %')).toBe(50);
    expect(parseEntryNumber('1/8')).toBeNull();
    expect(parseEntryNumber('3 4')).toBeNull();
    expect(parseEntryNumber('loud')).toBeNull();
    expect(parseEntryNumber('')).toBeNull();
    expect(parseEntryNumber('-')).toBeNull();
  });

  it('reads the number a readout starts with', () => {
    expect(readoutNumber('4.00k Hz')).toBe(4000);
    expect(readoutNumber('+12')).toBe(12);
    expect(readoutNumber('-0.5 dB')).toBe(-0.5);
    expect(readoutNumber('1/8')).toBe(1);
    expect(readoutNumber('Plate')).toBeNull();
  });

  it('finds the value whose readout says what was typed (Demo Mode)', () => {
    // 0..10 Hz with two decimals: 5 Hz is the middle of what shows "5.00 Hz".
    const hz = (n: number) => `${(n * 10).toFixed(2)} Hz`;
    const five = parseTextByReadout('5', hz) as number;
    expect(hz(five)).toBe('5.00 Hz');
    expect(Math.abs(five - 0.5)).toBeLessThan(1e-6);
    expect(hz(parseTextByReadout('7.25 Hz', hz) as number)).toBe('7.25 Hz');
    // Falling readouts.
    const down = (n: number) => `${Math.round((1 - n) * 100)}`;
    expect(down(parseTextByReadout('30', down) as number)).toBe('30');
    // Labels: the middle of the positions showing it.
    const labels = ['Off', 'Slow', 'Fast'];
    const pick = (n: number) => labels[Math.round(n * 2)];
    expect(parseTextByReadout('slow', pick)).toBeCloseTo(0.5, 2);
    expect(parseTextByReadout('fast', pick)).toBeCloseTo(0.875, 2);
    expect(parseTextByReadout('medium', pick)).toBeNull();
    expect(parseTextByReadout('', hz)).toBeNull();
  });
});
