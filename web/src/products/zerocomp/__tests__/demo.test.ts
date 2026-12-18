// ZeroComp's Demo Mode data must look exactly like what the hub would send.

import { describe, expect, it } from 'vitest';
import { validate } from '../../../protocol/__tests__/protocolFixtures';
import { type InstanceSnapshotMessage, PROTOCOL_VERSION } from '../../../protocol/types';
import { createDemoSnapshot, demoFrame, SLICES_PER_FRAME } from '../demo';

const settings = {
  thresholdDb: -24,
  ratio: 4,
  kneeDb: 6,
  attackMs: 10,
  releaseMs: 100,
  outputDb: 0,
  makeup: false,
};

describe('ZeroComp demo', () => {
  it('instance.snapshot built from createDemoSnapshot() is a valid HubToClientMessage', () => {
    const msg: InstanceSnapshotMessage = {
      v: PROTOCOL_VERSION,
      type: 'instance.snapshot',
      payload: createDemoSnapshot(),
    };
    expect(validate('HubToClientMessage', msg).errors).toBe('');
  });

  it('sends one level per meterLayout.levelFields entry and up to a frame of slices', () => {
    const { meterLayout } = createDemoSnapshot();
    const index = Object.fromEntries(meterLayout.levelFields.map((n, i) => [n, i]));
    let reduced = false;
    for (let f = 1; f <= 90; f++) {
      const frame = demoFrame(f / 30, settings, 1 / 30);
      expect(frame.length).toBe(meterLayout.levelFields.length);
      expect(frame[index.wfCount]).toBeLessThanOrEqual(SLICES_PER_FRAME);
      if (frame[index.grDb] > 1) reduced = true;
    }
    expect(reduced).toBe(true); // the phrase goes over a -24 dB threshold
  });
});
