// @vitest-environment jsdom
//
// Demo Mode drives simulated instances through the same store paths as a hub session, behind which
// a connection being made goes on.

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { genericDemoInstance } from '../../demo/__tests__/genericDemo';
import { demoBypassParam } from '../../demo/bypass';
import type { DemoInstance } from '../../demo/types';
import { meterSink, useRemoteStore } from '../remoteStore';

const fakeProduct: DemoInstance = {
  info: {
    instanceId: 'demo-fake-1',
    instanceShortId: 5,
    pluginType: 'fake',
    pluginName: 'Fake',
    trackName: 'Track',
    bypassed: false,
    nickname: '',
    format: 'Demo',
    schemaHash: 'fake-1',
  },
  createSnapshot: () => ({
    instanceId: 'demo-fake-1',
    instanceShortId: 5,
    schemaHash: 'fake-1',
    compact: false,
    meterLayout: { levelFields: ['peak'], spectrumBins: 0 },
    params: [
      { id: 'GAIN', name: 'Gain', kind: 'float', defaultNorm: 0, value: 0, displayText: '0%' },
      demoBypassParam(),
    ],
    state: { selected: 'a' },
  }),
  formatDisplayText: (_paramId, norm) => `${Math.round(norm * 100)}%`,
  tick: () => ({ levels: [0.5] }),
  invokeCommand: (request) =>
    request.command === 'mixcompare.selectTrack' ? { selected: request.args.trackId } : null,
};

describe('Demo Mode', () => {
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  });

  afterAll(() => {
    useRemoteStore.getState().exitDemoMode();
    vi.useRealTimers();
  });

  it('lists every simulated instance and opens none by itself', () => {
    useRemoteStore.getState().enterDemoMode([fakeProduct, genericDemoInstance]);
    const st = useRemoteStore.getState();
    expect(st).toMatchObject({ demo: true, phase: 'idle', activeInstanceId: null, params: {} });
    expect(st.instances.map((i) => i.instanceId)).toEqual(['demo-fake-1', 'demo-generic-1']);
  });

  it('opens an instance from the list', () => {
    useRemoteStore.getState().selectInstance('demo-fake-1');
    const st = useRemoteStore.getState();
    expect(st.activeInstanceId).toBe('demo-fake-1');
    expect(st.activeInstance?.pluginType).toBe('fake');
    expect(Object.keys(st.params)).toEqual(['GAIN', 'BYPASS']);
  });

  it('feeds meters through the binary decoder and simulates display texts', () => {
    vi.advanceTimersByTime(100);
    expect(meterSink.shortId).toBe(5);
    expect(Array.from(meterSink.latestLevels ?? [])).toEqual([0.5]);

    const { beginParam, setParam, endParam } = useRemoteStore.getState();
    beginParam('GAIN');
    setParam('GAIN', 0.25);
    endParam('GAIN');
    expect(useRemoteStore.getState().params.GAIN).toMatchObject({
      value: 0.25,
      displayText: '25%',
    });
  });

  it('applies the instance’s own command handling', () => {
    const { invokeCommand } = useRemoteStore.getState();
    invokeCommand({ command: 'mixcompare.selectTrack', args: { trackId: 'b' } });
    expect(useRemoteStore.getState().snapshot?.state).toEqual({ selected: 'b' });
    invokeCommand({ command: 'ui.identify', args: {} });
    expect(useRemoteStore.getState().snapshot?.state).toEqual({ selected: 'b' });
  });

  it('reads typed text from the demo readouts (the value box)', async () => {
    const { requestCommand } = useRemoteStore.getState();
    const read = (text: string) =>
      requestCommand({ command: 'param.parseText', args: { paramId: 'GAIN', text } });
    // The middle of the values that show "25%".
    for (const text of ['25', '25 %']) {
      const r = await read(text);
      expect(r.ok).toBe(true);
      expect(r.data?.value as number).toBeCloseTo(0.25, 6);
    }
    expect((await read('loud')).ok).toBe(false);
    expect(
      (await requestCommand({ command: 'param.parseText', args: { paramId: 'NOPE', text: '1' } }))
        .ok,
    ).toBe(false);
    // Other commands run as invokeCommand does.
    expect(
      await requestCommand({ command: 'mixcompare.selectTrack', args: { trackId: 'a' } }),
    ).toEqual({ ok: true });
    expect(useRemoteStore.getState().snapshot?.state).toEqual({ selected: 'a' });
  });

  it('opens another instance from the list, and the first one again', () => {
    const store = useRemoteStore;
    store.getState().leaveInstance();
    expect(store.getState()).toMatchObject({ activeInstanceId: null, params: {} });

    store.getState().selectInstance('demo-generic-1');
    expect(store.getState().activeInstance?.pluginType).toBe('demo-generic');
    expect(Object.keys(store.getState().params)).toEqual([
      'DRIVE',
      'MODE',
      'BYPASS',
      'MIX',
      'OUTPUT',
    ]);

    store.getState().leaveInstance();
    store.getState().selectInstance('demo-fake-1');
    expect(Object.keys(store.getState().params)).toEqual(['GAIN', 'BYPASS']);
  });

  it('a bypass from the list is still on in the opened plugin, and the other way round', () => {
    const store = useRemoteStore;
    const { setBypassed, selectInstance, leaveInstance } = store.getState();
    const listed = () => store.getState().instances.map((i) => i.bypassed);
    leaveInstance();
    setBypassed('demo-fake-1', true);
    expect(listed()).toEqual([true, undefined]);

    selectInstance('demo-fake-1');
    expect(store.getState().params.BYPASS.value).toBe(1);
    expect(store.getState().activeInstance?.bypassed).toBe(true);
    setBypassed('demo-fake-1', false);
    expect(store.getState().params.BYPASS.value).toBe(0);
    expect(store.getState().activeInstance?.bypassed).toBe(false);
    leaveInstance();
    expect(listed()).toEqual([false, undefined]);
  });

  it('leaves Demo Mode without a socket', () => {
    useRemoteStore.getState().exitDemoMode();
    expect(useRemoteStore.getState()).toMatchObject({
      phase: 'idle',
      demo: false,
      instances: [],
      activeInstanceId: null,
    });
    expect(meterSink.shortId).toBeNull();
  });
});
