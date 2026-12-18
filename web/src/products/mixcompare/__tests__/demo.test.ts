// MixCompare's Demo Mode data must look exactly like what the hub would send.

import { describe, expect, it } from 'vitest';
import { validate } from '../../../protocol/__tests__/protocolFixtures';
import {
  decodeBinaryMeterFrame,
  encodeLevelMeterFrame,
  type InstanceSnapshotMessage,
  isParamDescriptor,
  type ParamDescriptor,
  PROTOCOL_VERSION,
} from '../../../protocol/types';
import { createDemoSnapshot, DEMO_SHORT_ID, demoLevels, mixCompareDemo } from '../demo';

describe('MixCompare demo', () => {
  it('instance.snapshot built from createDemoSnapshot() is a valid HubToClientMessage', () => {
    const msg: InstanceSnapshotMessage = {
      v: PROTOCOL_VERSION,
      type: 'instance.snapshot',
      payload: createDemoSnapshot(),
    };
    expect(validate('HubToClientMessage', msg).errors).toBe('');
    expect(validate('MixCompareState', msg.payload.state).errors).toBe('');
  });

  it('meter frames decode with one level per meterLayout.levelFields entry', () => {
    const { meterLayout } = createDemoSnapshot();
    const frame = encodeLevelMeterFrame(DEMO_SHORT_ID, 3, demoLevels(0.5, true));
    const decoded = decodeBinaryMeterFrame(frame);
    expect(decoded?.instanceShortId).toBe(DEMO_SHORT_ID);
    expect(decoded?.levels?.length).toBe(meterLayout.levelFields.length);
  });

  it('moves the playback position (positionSec) only while playing, like the plugin', () => {
    const params: Record<string, ParamDescriptor> = {};
    for (const p of createDemoSnapshot().params) if (isParamDescriptor(p)) params[p.id] = p;
    const tick = mixCompareDemo.tick;
    if (!tick) throw new Error('MixCompare demo has no tick');

    // The position goes out as a state patch at about 10 Hz; the seek parameter is not moved.
    const positions: number[] = [];
    for (let i = 0; i <= 60; i++) {
      const out = tick({ tSec: i / 30, params, isGesturing: () => false });
      expect(out.paramChanges ?? []).toEqual([]);
      const pos = out.statePatch?.positionSec;
      if (typeof pos === 'number') positions.push(pos);
    }
    expect(positions.length).toBeGreaterThan(10);
    expect(positions[positions.length - 1]).toBeGreaterThan(positions[0]);

    const paused = { ...params, TRANSPORT_PLAYING: { ...params.TRANSPORT_PLAYING, value: 0 } };
    const still: unknown[] = [];
    for (let i = 61; i <= 90; i++) {
      const pos = tick({ tSec: i / 30, params: paused, isGesturing: () => false }).statePatch
        ?.positionSec;
      if (pos !== undefined) still.push(pos);
    }
    expect(still).toEqual([]);
  });

  it('selects a track on mixcompare.selectTrack and ignores other commands', () => {
    const state = createDemoSnapshot().state;
    expect(
      mixCompareDemo.invokeCommand?.(
        { command: 'mixcompare.selectTrack', args: { trackId: 'trk_02' } },
        state,
      ),
    ).toEqual({ activeTrackId: 'trk_02', durationSec: 188.5, positionSec: 0 });
    expect(mixCompareDemo.invokeCommand?.({ command: 'ui.identify', args: {} }, state)).toBeNull();
  });

  it('seeks on every mixcompare.seek, also to the same position twice', () => {
    const state = createDemoSnapshot().state;
    const seek = () =>
      mixCompareDemo.invokeCommand?.(
        { command: 'mixcompare.seek', args: { positionSec: 32.5 } },
        state,
      );
    expect(seek()).toEqual({ positionSec: 32.5 });
    expect(seek()).toEqual({ positionSec: 32.5 });
  });
});
