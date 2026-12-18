// What Demo Mode feeds into the store must look exactly like what the hub would send.

import { describe, expect, it } from 'vitest';
import {
  buildDemoMeterFrame,
  createDemoSnapshot,
  DEMO_INSTANCES,
  DEMO_SHORT_ID,
} from '../demoMock';
import {
  decodeBinaryMeterFrame,
  PROTOCOL_VERSION,
  type InstanceSnapshotMessage,
  type InstancesListMessage,
} from '../types';
import { validate } from './protocolFixtures';

describe('Demo Mode data', () => {
  it('instances.list built from DEMO_INSTANCES is a valid HubToClientMessage', () => {
    const msg: InstancesListMessage = {
      v: PROTOCOL_VERSION,
      type: 'instances.list',
      payload: { instances: DEMO_INSTANCES },
    };
    expect(validate('HubToClientMessage', msg).errors).toBe('');
  });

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
    const decoded = decodeBinaryMeterFrame(buildDemoMeterFrame(3, 0.5, true));
    expect(decoded?.instanceShortId).toBe(DEMO_SHORT_ID);
    expect(decoded?.levels?.length).toBe(meterLayout.levelFields.length);
  });
});
