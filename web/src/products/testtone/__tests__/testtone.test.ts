// TestTone's value maths must match the plugin (makeLogRange(20, 20000), NormalisableRange(-90, 0,
// 0.1)) and its Demo Mode data must look like what the hub would send.

import { describe, expect, it } from 'vitest';
import { validate } from '../../../protocol/__tests__/protocolFixtures';
import { type InstanceSnapshotMessage, PROTOCOL_VERSION } from '../../../protocol/types';
import { createDemoSnapshot, formatDemoDisplayText } from '../demo';
import {
  FREQ,
  formatDbfs,
  formatFrequency,
  LEVEL,
  parseFrequency,
  parseNumber,
  readTestToneState,
} from '../params';

describe('TestTone parameters', () => {
  it('maps the frequency like the plugin’s log range', () => {
    expect(FREQ.toNorm(20)).toBe(0);
    expect(FREQ.toNorm(20000)).toBeCloseTo(1, 12);
    expect(FREQ.toNorm(1000)).toBeCloseTo(Math.log(50) / Math.log(1000), 12);
    for (const hz of [20, 60, 440, 1000, 12345, 20000])
      expect(FREQ.fromNorm(FREQ.toNorm(hz))).toBe(hz);
  });

  it('maps the level linearly over -90..0 dB in 0.1 dB steps', () => {
    expect(LEVEL.toNorm(-18)).toBeCloseTo(0.8, 12);
    expect(LEVEL.fromNorm(0.8)).toBe(-18);
    expect(LEVEL.fromNorm(LEVEL.toNorm(-0.1))).toBe(-0.1);
    expect(LEVEL.fromNorm(0.123456)).toBe(-78.9);
  });

  it('formats and parses values like the plugin', () => {
    expect(formatFrequency(1000)).toBe('1k');
    expect(formatFrequency(1500)).toBe('1.5k');
    expect(formatFrequency(440)).toBe('440');
    expect(formatFrequency(60)).toBe('60.0');
    expect(formatFrequency(FREQ.fromNorm(FREQ.toNorm(1000)))).toBe('1k'); // no float error
    expect(parseFrequency('1.5k')).toBe(1500);
    expect(parseFrequency('440 Hz')).toBe(440);
    expect(parseFrequency('x')).toBeNull();
    expect(formatDbfs(-18)).toBe('-18');
    expect(formatDbfs(-0.1)).toBe('-0.1');
    expect(parseNumber('-6 dB')).toBe(-6);
  });

  it('reads numChannels, treating anything else as stereo', () => {
    expect(readTestToneState({ numChannels: 1 })).toEqual({ numChannels: 1 });
    expect(readTestToneState({ numChannels: 'x' })).toEqual({ numChannels: 2 });
    expect(readTestToneState(null)).toEqual({ numChannels: 2 });
  });
});

describe('TestTone demo', () => {
  it('instance.snapshot built from createDemoSnapshot() is a valid HubToClientMessage', () => {
    const msg: InstanceSnapshotMessage = {
      v: PROTOCOL_VERSION,
      type: 'instance.snapshot',
      payload: createDemoSnapshot(),
    };
    expect(validate('HubToClientMessage', msg).errors).toBe('');
    expect(validate('TestToneState', createDemoSnapshot().state).errors).toBe('');
  });

  it('has the plugin’s parameters and no meters', () => {
    const snap = createDemoSnapshot();
    expect(snap.params.map((p) => p.id)).toEqual([
      'TONE_TYPE',
      'FREQUENCY',
      'DBFS',
      'ON',
      'CH_L',
      'CH_R',
      'BYPASS',
    ]);
    expect(snap.meterLayout).toEqual({ levelFields: [], spectrumBins: 0 });
    expect(formatDemoDisplayText('TONE_TYPE', 1)).toBe('Pink Noise');
    expect(formatDemoDisplayText('ON', 1)).toBe('On');
  });
});
