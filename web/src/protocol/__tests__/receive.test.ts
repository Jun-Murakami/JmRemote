// Receive-side helpers: envelope parsing and snapshot parameter shapes.

import { describe, expect, it } from 'vitest';
import { isParamDescriptor, parseHubToClientMessage } from '../types';
import { listFixtures } from './protocolFixtures';

const hubToClient = listFixtures('valid/hub-to-client');

function fixtureText(file: string): string {
  const found = hubToClient.find((f) => f.name.endsWith(file));
  if (!found) throw new Error(`missing fixture valid/hub-to-client/${file}`);
  return found.text;
}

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
    const full = parseHubToClientMessage(fixtureText('instance.snapshot.full.json'));
    const compact = parseHubToClientMessage(fixtureText('instance.snapshot.compact.json'));
    if (full?.type !== 'instance.snapshot' || compact?.type !== 'instance.snapshot') {
      throw new Error('snapshot fixtures missing');
    }
    expect(full.payload.params.every(isParamDescriptor)).toBe(true);
    expect(compact.payload.params.some(isParamDescriptor)).toBe(false);
  });
});
