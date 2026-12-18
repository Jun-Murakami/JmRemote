// ZeroComp's parameter curves, static curve and auto makeup, as in the plugin.

import { describe, expect, it } from 'vitest';
import {
  ATTACK,
  autoMakeupDb,
  clampScHz,
  compressorOutputDb,
  formatMs,
  formatScHz,
  OUTPUT,
  parseNumber,
  parseScHz,
  RATIO,
  RATIO_MARKS,
  SC_HPF_OFF_HZ,
  SC_LPF_OFF_HZ,
  THRESHOLD,
} from '../params';

describe('ranges', () => {
  it('maps the linear and log parameters both ways', () => {
    expect(THRESHOLD.fromNorm(0.5)).toBe(-40);
    expect(OUTPUT.toNorm(0)).toBe(0.5);
    expect(RATIO.fromNorm(0.5)).toBeCloseTo(10, 9);
    expect(RATIO.toNorm(100)).toBeCloseTo(1, 12);
    expect(ATTACK.fromNorm(ATTACK.toNorm(10))).toBeCloseTo(10, 9);
  });

  it('draws the ratio fader upside down (1:1 at the top)', () => {
    expect(RATIO_MARKS[0]).toEqual({ pos: 1, label: '1' });
    expect(RATIO_MARKS.at(-1)?.pos).toBeCloseTo(0, 12);
  });
});

describe('static curve', () => {
  it('passes below the threshold and compresses above it', () => {
    expect(compressorOutputDb(-30, -20, 4, 0)).toBe(-30);
    expect(compressorOutputDb(-10, -20, 4, 0)).toBeCloseTo(-17.5, 9);
  });

  it('blends inside the knee and meets the hard curve at its edges', () => {
    const hardAbove = compressorOutputDb(-17, -20, 4, 0);
    expect(compressorOutputDb(-17, -20, 4, 6)).toBeCloseTo(hardAbove, 9);
    expect(compressorOutputDb(-23, -20, 4, 6)).toBeCloseTo(-23, 9);
    expect(compressorOutputDb(-20, -20, 4, 6)).toBeLessThan(-20);
  });

  it('makes up half of the reduction at 0 dB', () => {
    expect(autoMakeupDb(-20, 4)).toBeCloseTo(7.5, 9);
    expect(autoMakeupDb(0, 4)).toBe(0);
    expect(autoMakeupDb(-20, 1)).toBe(0);
  });
});

describe('side-chain filters', () => {
  it('shows OFF at the ends and plain Hz otherwise', () => {
    expect(formatScHz(10, true)).toBe('OFF');
    expect(formatScHz(120.04, false)).toBe('120');
    expect(formatScHz(85.55, false)).toBe('85.6');
  });

  it('reads "off" or a number', () => {
    expect(parseScHz('off', 'hpf')).toBe(SC_HPF_OFF_HZ);
    expect(parseScHz('OFF', 'lpf')).toBe(SC_LPF_OFF_HZ);
    expect(parseScHz('150', 'hpf')).toBe(150);
    expect(parseScHz('99999', 'lpf')).toBe(SC_LPF_OFF_HZ);
  });

  it('keeps HPF at or below LPF, unless the other one is off', () => {
    expect(clampScHz('hpf', 5000, 2000)).toBe(2000);
    expect(clampScHz('hpf', 5000, SC_LPF_OFF_HZ)).toBe(5000);
    expect(clampScHz('lpf', 100, 300)).toBe(300);
    expect(clampScHz('lpf', 100, SC_HPF_OFF_HZ)).toBe(100);
  });
});

describe('text', () => {
  it('formats times like the plugin', () => {
    expect(formatMs(0.25)).toBe('0.25');
    expect(formatMs(2.5)).toBe('2.5');
    expect(formatMs(250.4)).toBe('250');
  });

  it('parses typed numbers, optionally taking a positive one as negative', () => {
    expect(parseNumber('-12.5 dB')).toBe(-12.5);
    expect(parseNumber('12', true)).toBe(-12);
    expect(parseNumber('x')).toBeNull();
  });
});
