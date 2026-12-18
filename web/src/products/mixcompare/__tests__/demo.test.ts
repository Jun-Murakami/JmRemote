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

  it('advances the transport only while playing and not being dragged', () => {
    const params: Record<string, ParamDescriptor> = {};
    for (const p of createDemoSnapshot().params) if (isParamDescriptor(p)) params[p.id] = p;
    const tick = mixCompareDemo.tick;
    if (!tick) throw new Error('MixCompare demo has no tick');

    const moving = tick({ tSec: 1, params, isGesturing: () => false });
    expect(moving.paramChanges?.map((c) => c.id)).toEqual(['TRANSPORT_SEEK_NORM']);
    expect(tick({ tSec: 1, params, isGesturing: () => true }).paramChanges).toEqual([]);

    const paused = { ...params, TRANSPORT_PLAYING: { ...params.TRANSPORT_PLAYING, value: 0 } };
    expect(tick({ tSec: 1, params: paused, isGesturing: () => false }).paramChanges).toEqual([]);
  });

  it('selects a track on mixcompare.selectTrack and ignores other commands', () => {
    const state = createDemoSnapshot().state;
    expect(
      mixCompareDemo.invokeCommand?.(
        { command: 'mixcompare.selectTrack', args: { trackId: 'trk_02' } },
        state,
      ),
    ).toEqual({ activeTrackId: 'trk_02' });
    expect(mixCompareDemo.invokeCommand?.({ command: 'ui.identify', args: {} }, state)).toBeNull();
  });
});
