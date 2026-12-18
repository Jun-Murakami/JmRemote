import { describe, expect, it } from 'vitest';
import type { PublicInstanceInfo } from '../../protocol/generated/messages';
import { moveId, orderInstances } from '../instanceOrder';

function inst(instanceId: string, instanceShortId: number): PublicInstanceInfo {
  return {
    instanceId,
    instanceShortId,
    pluginType: 'generic',
    pluginName: 'P',
    trackName: '',
    nickname: '',
    format: 'VST3',
    schemaHash: 'h',
  };
}

describe('orderInstances', () => {
  const list = [inst('a', 1), inst('b', 2), inst('c', 3)];

  it('follows the given ids and keeps the same objects', () => {
    const out = orderInstances(list, ['c', 'a', 'b']);
    expect(out.map((i) => i.instanceId)).toEqual(['c', 'a', 'b']);
    expect(out[0]).toBe(list[2]);
  });

  it('skips unknown ids and appends unlisted instances in their order', () => {
    const out = orderInstances(list, ['gone', 'b', 'b']);
    expect(out.map((i) => i.instanceId)).toEqual(['b', 'a', 'c']);
  });
});

describe('moveId', () => {
  it('moves an id down and up', () => {
    expect(moveId(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveId(['a', 'b', 'c', 'd'], 3, 1)).toEqual(['a', 'd', 'b', 'c']);
  });

  it('leaves the order alone for an index out of range', () => {
    expect(moveId(['a', 'b'], -1, 1)).toEqual(['a', 'b']);
    expect(moveId(['a', 'b'], 0, 5)).toEqual(['a', 'b']);
  });
});
