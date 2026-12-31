// ZeroGate's parameter curves, texts and static curve, as in the plugin.

import { describe, expect, it } from 'vitest';
import {
  ATTACK,
  formatMs,
  formatRatio,
  formatThreshold,
  type GateCurve,
  gateReductionDb,
  HOLD,
  OUTPUT,
  parseRatio,
  parseThreshold,
  RANGE,
  RANGE_MARKS,
  RATIO,
  RELEASE,
  RELEASE_MARKS,
  THRESHOLD,
  THRESHOLD_MARKS,
} from '../params';

describe('ranges', () => {
  it('maps the linear and log parameters both ways', () => {
    expect(THRESHOLD.fromNorm(0.5)).toBe(-40);
    expect(RANGE.toNorm(-40)).toBe(0.5);
    expect(OUTPUT.toNorm(0)).toBe(0.5);
    expect(RATIO.fromNorm(0.5)).toBeCloseTo(10, 9);
    expect(ATTACK.fromNorm(ATTACK.toNorm(1))).toBeCloseTo(1, 9);
    expect(HOLD.fromNorm(1)).toBeCloseTo(2000, 6);
    expect(RELEASE.fromNorm(1)).toBeCloseTo(4000, 6);
  });

  it('labels the marks like the plugin', () => {
    expect(THRESHOLD_MARKS.at(-1)).toEqual({ pos: 0, label: 'OFF' });
    expect(RANGE_MARKS.map((m) => m.label)).toEqual(['-80', '-60', '-40', '-20', '0']);
    expect(RELEASE_MARKS.at(-1)?.label).toBe('1k');
  });
});

describe('text', () => {
  it('reads OFF at the bottom of the threshold', () => {
    expect(formatThreshold(-80)).toBe('OFF');
    expect(formatThreshold(-79.9)).toBe('-79.9');
    expect(parseThreshold('off')).toBe(-80);
    expect(parseThreshold('30')).toBe(-30);
    expect(parseThreshold('')).toBeNull();
  });

  it('reads the highest ratio as infinite', () => {
    expect(formatRatio(100)).toBe('∞');
    expect(formatRatio(RATIO.fromNorm(1))).toBe('∞');
    expect(formatRatio(20.4)).toBe('20');
    expect(formatRatio(4)).toBe('4.0');
    expect(parseRatio('∞:1')).toBe(100);
    expect(parseRatio('inf')).toBe(100);
    expect(parseRatio('4:1')).toBe(4);
    expect(parseRatio('x')).toBeNull();
  });

  it('chooses the digits of a time after rounding', () => {
    expect(formatMs(0.05)).toBe('0.05');
    expect(formatMs(0.99999)).toBe('1.0');
    expect(formatMs(9.99)).toBe('10');
    expect(formatMs(250.4)).toBe('250');
  });
});

describe('static curve', () => {
  const gate: GateCurve = { duck: false, thresholdDb: -40, ratio: 4, rangeDb: -40, kneeDb: 0 };

  it('a gate turns down what is below the threshold', () => {
    expect(gateReductionDb(-40, gate)).toBe(0);
    expect(gateReductionDb(-20, gate)).toBe(0);
    expect(gateReductionDb(-50, gate)).toBeCloseTo(30, 9);
  });

  it('a ducker turns down what is above it', () => {
    const duck = { ...gate, duck: true };
    expect(gateReductionDb(-50, duck)).toBe(0);
    expect(gateReductionDb(-30, duck)).toBeCloseTo(30, 9);
  });

  it('stops at Range', () => {
    expect(gateReductionDb(-80, gate)).toBe(40);
    expect(gateReductionDb(-80, { ...gate, rangeDb: 0 })).toBe(0);
  });

  it('has its knee on the side it turns down, meeting the straight part', () => {
    const soft = { ...gate, kneeDb: 6 };
    expect(gateReductionDb(-40, soft)).toBe(0);
    expect(gateReductionDb(-43, soft)).toBeCloseTo((3 * 9) / 12, 9);
    expect(gateReductionDb(-46, soft)).toBeCloseTo(9, 9);
    expect(gateReductionDb(-46.001, soft)).toBeCloseTo(9.003, 6);
  });

  it('does nothing while the threshold is off', () => {
    expect(gateReductionDb(-120, { ...gate, thresholdDb: -80 })).toBe(0);
    expect(gateReductionDb(0, { ...gate, thresholdDb: -80, duck: true })).toBe(0);
  });
});
