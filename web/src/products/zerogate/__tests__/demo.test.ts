// ZeroGate's Demo Mode data must look exactly like what the hub would send.

import { beforeEach, describe, expect, it } from 'vitest';
import { validate } from '../../../protocol/__tests__/protocolFixtures';
import { type InstanceSnapshotMessage, PROTOCOL_VERSION } from '../../../protocol/types';
import { createDemoSnapshot, type DemoGateSettings, demoFrame, SLICES_PER_FRAME } from '../demo';

const settings: DemoGateSettings = {
  duck: false,
  thresholdDb: -30,
  ratio: 4,
  rangeDb: -40,
  hysteresisDb: 6,
  kneeDb: 6,
  attackMs: 1,
  holdMs: 50,
  releaseMs: 100,
  outputDb: 0,
};

/** Input level and reduction, frame by frame, over `seconds`. */
function run(s: DemoGateSettings, seconds = 6) {
  const { meterLayout } = createDemoSnapshot();
  const index = Object.fromEntries(meterLayout.levelFields.map((n, i) => [n, i]));
  const frames: { detectorDb: number; grDb: number }[] = [];
  for (let f = 1; f <= seconds * 30; f++) {
    const frame = demoFrame(f / 30, s, 1 / 30);
    expect(frame.length).toBe(meterLayout.levelFields.length);
    expect(frame[index.wfCount]).toBeLessThanOrEqual(SLICES_PER_FRAME);
    frames.push({ detectorDb: frame[index.detectorDb], grDb: frame[index.grDb] });
  }
  return frames;
}

describe('ZeroGate demo', () => {
  beforeEach(() => {
    createDemoSnapshot();
  });

  it('instance.snapshot built from createDemoSnapshot() is a valid HubToClientMessage', () => {
    const msg: InstanceSnapshotMessage = {
      v: PROTOCOL_VERSION,
      type: 'instance.snapshot',
      payload: createDemoSnapshot(),
    };
    expect(validate('HubToClientMessage', msg).errors).toBe('');
  });

  it('the gate opens for the hits and closes on the bleed between them', () => {
    const frames = run(settings);
    expect(Math.max(...frames.map((f) => f.grDb))).toBeGreaterThan(20);
    const open = frames.filter((f) => f.grDb < 0.1);
    expect(open.length).toBeGreaterThan(10);
    expect(Math.max(...open.map((f) => f.detectorDb))).toBeGreaterThan(-15);
  });

  it('the ducker does it the other way round', () => {
    const frames = run({ ...settings, duck: true });
    const loudest = frames.reduce((a, b) => (b.detectorDb > a.detectorDb ? b : a));
    expect(loudest.grDb).toBeGreaterThan(20);
    expect(Math.min(...frames.map((f) => f.grDb))).toBeLessThan(1);
  });

  it('leaves the sound alone while the threshold is off', () => {
    expect(run({ ...settings, thresholdDb: -80 }).every((f) => f.grDb === 0)).toBe(true);
  });
});
