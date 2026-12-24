// The phone must move and read MixCompare's controls exactly as the plugin window does.

import { describe, expect, it } from 'vitest';
import {
  dbToFaderPos,
  faderPosToDb,
  formatClock,
  formatGainDb,
  formatLpfFreq,
  GAIN_MIN_DB,
  gainDbFromNorm,
  gainNormFromDb,
  lpfFreqFromNorm,
  lpfFreqToSlider,
  lpfNormFromFreq,
  lpfSliderToFreq,
  parseGainDb,
  parseLpfFreq,
} from '../curves';

describe('gain fader curve (GainFader.tsx)', () => {
  it('puts -15 dB at half travel and spans -∞..0 dB', () => {
    expect(faderPosToDb(0.5)).toBeCloseTo(-15, 1);
    expect(faderPosToDb(0)).toBe(GAIN_MIN_DB);
    expect(faderPosToDb(1)).toBe(0);
  });

  it('round-trips dB and travel', () => {
    for (const db of [-60, -30, -18, -6, -1, -0.1]) {
      expect(faderPosToDb(dbToFaderPos(db))).toBeCloseTo(db, 6);
    }
  });

  it('maps the parameter linearly over the descriptor range (-120..0 dB)', () => {
    const param = {
      id: 'HOST_GAIN',
      name: 'Host Gain',
      kind: 'float' as const,
      minReal: -120,
      maxReal: 0,
      defaultNorm: 1,
      value: 1,
      displayText: '',
    };
    expect(gainDbFromNorm(0.5, param)).toBe(-60);
    expect(gainNormFromDb(-6, param)).toBeCloseTo(114 / 120, 9);
    expect(gainDbFromNorm(1, undefined)).toBe(0);
  });

  it('formats and parses values as the value box does', () => {
    expect(formatGainDb(GAIN_MIN_DB)).toBe('-∞');
    expect(formatGainDb(-6.25)).toBe('-6.3');
    expect(parseGainDb('-6')).toBe(-6);
    expect(parseGainDb('-6.5 dB')).toBe(-6.5);
    expect(parseGainDb('-inf')).toBe(GAIN_MIN_DB);
    expect(parseGainDb('')).toBe(GAIN_MIN_DB);
    expect(parseGainDb('3')).toBe(0);
    expect(parseGainDb('abc')).toBeNull();
  });
});

describe('low pass filter (Controls.tsx)', () => {
  it('puts 500 Hz in the middle of the slider, log on both sides', () => {
    expect(lpfSliderToFreq(0)).toBeCloseTo(20, 6);
    expect(lpfSliderToFreq(0.5)).toBeCloseTo(500, 6);
    expect(lpfSliderToFreq(1)).toBeCloseTo(20000, 3);
    for (const hz of [20, 100, 500, 2000, 10000, 20000]) {
      expect(lpfSliderToFreq(lpfFreqToSlider(hz))).toBeCloseTo(hz, 3);
    }
  });

  it('maps the parameter linearly over 20 Hz..20 kHz', () => {
    expect(lpfFreqFromNorm(0, undefined)).toBe(20);
    expect(lpfFreqFromNorm(1, undefined)).toBe(20000);
    expect(lpfNormFromFreq(2000, undefined)).toBeCloseTo(1980 / 19980, 9);
  });

  it('shows a round cutoff as set, although the plugin sends a 32-bit normalized value', () => {
    for (const [hz, text] of [
      [120, '120'],
      [999, '999'],
      [1000, '1.0k'],
      [2000, '2.0k'],
      [12000, '12.0k'],
    ] as const) {
      const sent = Math.fround(lpfNormFromFreq(hz, undefined));
      expect(formatLpfFreq(lpfFreqFromNorm(sent, undefined))).toBe(text);
    }
  });

  it('formats and parses the cutoff like the plugin', () => {
    expect(formatLpfFreq(20000)).toBe('20.0k');
    expect(formatLpfFreq(1250)).toBe('1.2k');
    expect(formatLpfFreq(800.7)).toBe('800');
    expect(parseLpfFreq('2k')).toBe(2000);
    expect(parseLpfFreq('2.5kHz')).toBe(2500);
    expect(parseLpfFreq('800hz')).toBe(800);
    expect(parseLpfFreq('5')).toBe(20);
    expect(parseLpfFreq('x')).toBeNull();
  });
});

describe('time', () => {
  it('shows mm:ss with two-digit minutes', () => {
    expect(formatClock(0)).toBe('00:00');
    expect(formatClock(214)).toBe('03:34');
    expect(formatClock(-3)).toBe('00:00');
  });
});
