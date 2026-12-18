// TinyVU's Demo Mode data must look exactly like what the hub would send.

import { describe, expect, it } from 'vitest';
import { validate } from '../../../protocol/__tests__/protocolFixtures';
import {
  decodeBinaryMeterFrame,
  encodeLevelMeterFrame,
  type InstanceSnapshotMessage,
  PROTOCOL_VERSION,
} from '../../../protocol/types';
import { createDemoSnapshot, DEMO_SHORT_ID, demoLevels, formatDemoDisplayText } from '../demo';
import { angleToPosition, positionToAngle, targetAngle, VU_CLIP_ANGLE, VuBallistics } from '../vu';

describe('TinyVU demo', () => {
  it('instance.snapshot built from createDemoSnapshot() is a valid HubToClientMessage', () => {
    const msg: InstanceSnapshotMessage = {
      v: PROTOCOL_VERSION,
      type: 'instance.snapshot',
      payload: createDemoSnapshot(),
    };
    expect(validate('HubToClientMessage', msg).errors).toBe('');
    expect(validate('TinyVuState', msg.payload.state).errors).toBe('');
  });

  it('meter frames decode with one level per meterLayout.levelFields entry', () => {
    const { meterLayout } = createDemoSnapshot();
    const decoded = decodeBinaryMeterFrame(encodeLevelMeterFrame(DEMO_SHORT_ID, 1, demoLevels(1)));
    expect(decoded?.instanceShortId).toBe(DEMO_SHORT_ID);
    expect(decoded?.levels?.length).toBe(meterLayout.levelFields.length);
  });

  it('moves around 0 VU at the default reference and lights the peak lamp now and then', () => {
    // The needle as the phone draws it: 30 Hz frames through the plugin's ballistics.
    const ballistics = new VuBallistics();
    const angles: number[] = [];
    for (let t = 0; t < 14; t += 1 / 30) {
      const target = angleToPosition(targetAngle(demoLevels(t)[0], -18));
      angles.push(positionToAngle(ballistics.process(target, 1 / 30)));
    }
    const settled = angles.slice(30);
    expect(Math.min(...settled)).toBeLessThan(-3); // below -3 VU in the quiet parts
    expect(Math.max(...settled)).toBeGreaterThanOrEqual(VU_CLIP_ANGLE); // both hits light the lamp
    expect(settled.filter((a) => a >= VU_CLIP_ANGLE).length / settled.length).toBeLessThan(0.15);
  });

  it('formats display texts as the plugin does', () => {
    expect(formatDemoDisplayText('REFERENCE_LEVEL', 0.25)).toBe('-18');
    expect(formatDemoDisplayText('REFERENCE_LEVEL', 1)).toBe('0');
    expect(formatDemoDisplayText('THEME', 1)).toBe('Light');
    expect(formatDemoDisplayText('THEME', 0)).toBe('Dark');
  });
});
