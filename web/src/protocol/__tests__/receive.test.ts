// Receive-side helpers: envelope parsing and MixCompare state reading.

import { describe, expect, it } from 'vitest';
import { readMixCompareState } from '../mixCompareState';
import { isParamDescriptor, parseHubToClientMessage } from '../types';
import { listFixtures } from './protocolFixtures';

const hubToClient = listFixtures('valid/hub-to-client');

describe('parseHubToClientMessage', () => {
  it.each(hubToClient)('parses $name', ({ text }) => {
    const msg = parseHubToClientMessage(text);
    expect(msg).toEqual(JSON.parse(text));
  });

  it('returns null for non-JSON and non-envelope values', () => {
    expect(parseHubToClientMessage('{"v":1,"type":"sys.pong","payload":')).toBeNull();
    expect(parseHubToClientMessage('null')).toBeNull();
    expect(parseHubToClientMessage('[1,2]')).toBeNull();
    expect(parseHubToClientMessage('{"v":1,"payload":{}}')).toBeNull();
    expect(parseHubToClientMessage('{"v":1,"type":"sys.pong"}')).toBeNull();
    expect(parseHubToClientMessage('{"v":1,"type":"sys.pong","payload":[]}')).toBeNull();
  });

  it('passes unknown types through for the caller to ignore', () => {
    const msg = parseHubToClientMessage('{"v":1,"type":"future.thing","payload":{"x":1}}');
    expect(msg?.type).toBe('future.thing');
  });
});

describe('isParamDescriptor', () => {
  it('tells full descriptors from compact values in snapshot fixtures', () => {
    const full = parseHubToClientMessage(
      hubToClient.find((f) => f.name.endsWith('instance.snapshot.full.json'))!.text,
    );
    const compact = parseHubToClientMessage(
      hubToClient.find((f) => f.name.endsWith('instance.snapshot.compact.json'))!.text,
    );
    if (full?.type !== 'instance.snapshot' || compact?.type !== 'instance.snapshot') {
      throw new Error('snapshot fixtures missing');
    }
    expect(full.payload.params.every(isParamDescriptor)).toBe(true);
    expect(compact.payload.params.some(isParamDescriptor)).toBe(false);
  });
});

describe('readMixCompareState', () => {
  it('returns fixture state unchanged', () => {
    const snapshot = parseHubToClientMessage(
      hubToClient.find((f) => f.name.endsWith('instance.snapshot.full.json'))!.text,
    );
    if (snapshot?.type !== 'instance.snapshot') throw new Error('snapshot fixture missing');
    expect(readMixCompareState(snapshot.payload.state)).toEqual(snapshot.payload.state);
  });

  it('falls back to empty values for missing or malformed fields', () => {
    expect(readMixCompareState(undefined)).toEqual({
      activeTrackId: '',
      durationSec: 0,
      playlist: [],
    });
    expect(
      readMixCompareState({
        activeTrackId: 5,
        durationSec: '1',
        playlist: [{ id: 'a', title: 'A', durationSec: 1 }, { id: 'b' }, null, 'x'],
      }),
    ).toEqual({
      activeTrackId: '',
      durationSec: 0,
      playlist: [{ id: 'a', title: 'A', durationSec: 1 }],
    });
    expect(readMixCompareState({ playlist: 'nope' }).playlist).toEqual([]);
  });
});
