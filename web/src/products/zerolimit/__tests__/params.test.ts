// ZeroLimit's parameter curves and the Link rule, as in the plugin.

import { describe, expect, it } from 'vitest';
import {
  formatReleaseMs,
  gainDbFromNorm,
  gainNormFromDb,
  linkedOutputDb,
  linkedThresholdDb,
  parseGainDb,
  parseReleaseMs,
  releaseMsFromNorm,
  releaseNormFromMs,
} from '../params';

describe('gain curve (-30..0 dB, linear)', () => {
  it('maps both ways', () => {
    expect(gainDbFromNorm(0)).toBe(-30);
    expect(gainDbFromNorm(1)).toBe(0);
    expect(gainDbFromNorm(0.5)).toBe(-15);
    expect(gainNormFromDb(-6)).toBeCloseTo(0.8, 9);
    expect(gainNormFromDb(10)).toBe(1);
  });

  it('reads typed values, taking a positive number as negative', () => {
    expect(parseGainDb('-6.5')).toBe(-6.5);
    expect(parseGainDb('6')).toBe(-6);
    expect(parseGainDb('-40')).toBe(-30);
    expect(parseGainDb('')).toBeNull();
  });
});

describe('release curve (0.01..1000 ms, log)', () => {
  it('maps the parameter normalisation both ways', () => {
    expect(releaseMsFromNorm(0)).toBeCloseTo(0.01, 12);
    expect(releaseMsFromNorm(1)).toBeCloseTo(1000, 9);
    expect(releaseMsFromNorm(0.4)).toBeCloseTo(1, 9);
    expect(releaseNormFromMs(100)).toBeCloseTo(0.8, 9);
  });

  it('formats like the plugin', () => {
    expect(formatReleaseMs(0.01)).toBe('0.010');
    expect(formatReleaseMs(1)).toBe('1.00');
    expect(formatReleaseMs(12.34)).toBe('12.3');
    expect(formatReleaseMs(250.4)).toBe('250');
  });

  it('reads typed values within the range', () => {
    expect(parseReleaseMs('5')).toBe(5);
    expect(parseReleaseMs('5000')).toBe(1000);
    expect(parseReleaseMs('0')).toBeNull();
    expect(parseReleaseMs('abc')).toBeNull();
  });
});

describe('Link', () => {
  it('moves the other fader by the same amount, keeping Output - Threshold', () => {
    // Output - Threshold = +4 dB at the start of the gesture.
    expect(linkedOutputDb(-10, 4)).toBe(-6);
    expect(linkedThresholdDb(-6, 4)).toBe(-10);
  });

  it('stops the other fader at the end of its range', () => {
    expect(linkedOutputDb(-2, 4)).toBe(0);
    expect(linkedThresholdDb(-28, 4)).toBe(-30);
  });
});
