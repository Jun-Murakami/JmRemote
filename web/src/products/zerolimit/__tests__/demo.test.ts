// ZeroLimit's Demo Mode data must look exactly like what the hub would send.

import { describe, expect, it } from 'vitest';
import { appendFrameSlices, WaveformRing } from '../../../core';
import { validate } from '../../../protocol/__tests__/protocolFixtures';
import {
  decodeBinaryMeterFrame,
  encodeLevelMeterFrame,
  type InstanceSnapshotMessage,
  PROTOCOL_VERSION,
} from '../../../protocol/types';
import { createDemoSnapshot, DEMO_SHORT_ID, demoFrame, SLICES_PER_FRAME } from '../demo';

describe('ZeroLimit demo', () => {
  it('instance.snapshot built from createDemoSnapshot() is a valid HubToClientMessage', () => {
    const msg: InstanceSnapshotMessage = {
      v: PROTOCOL_VERSION,
      type: 'instance.snapshot',
      payload: createDemoSnapshot(),
    };
    expect(validate('HubToClientMessage', msg).errors).toBe('');
  });

  it('sends one level per meterLayout.levelFields entry', () => {
    const { meterLayout } = createDemoSnapshot();
    const frame = demoFrame(1, -6, 0, 1 / 30);
    expect(frame.length).toBe(meterLayout.levelFields.length);
    const decoded = decodeBinaryMeterFrame(encodeLevelMeterFrame(DEMO_SHORT_ID, 1, frame));
    expect(decoded?.levels?.length).toBe(meterLayout.levelFields.length);
  });

  it('carries about 200 waveform slices a second, at most a frame full', () => {
    const { meterLayout } = createDemoSnapshot();
    const index = Object.fromEntries(meterLayout.levelFields.map((n, i) => [n, i]));
    const fields = {
      count: index.wfCount,
      peaks: Array.from({ length: SLICES_PER_FRAME }, (_, i) => index[`wfPeak${i}`]),
      grDbs: Array.from({ length: SLICES_PER_FRAME }, (_, i) => index[`wfGr${i}`]),
    };
    createDemoSnapshot();
    const ring = new WaveformRing(1400);
    let slices = 0;
    let reduced = false;
    for (let f = 1; f <= 60; f++) {
      const frame = demoFrame(f / 30, -6, 0, 1 / 30);
      const n = appendFrameSlices(ring, frame, fields);
      expect(n).toBeLessThanOrEqual(SLICES_PER_FRAME);
      slices += n;
      if (frame[index.grDb] > 0) reduced = true;
    }
    expect(slices).toBeGreaterThanOrEqual(395);
    expect(slices).toBeLessThanOrEqual(401);
    expect(reduced).toBe(true); // the beat goes over a -6 dB threshold
  });
});
