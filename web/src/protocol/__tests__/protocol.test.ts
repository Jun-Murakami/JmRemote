import { describe, expect, it } from 'vitest';
import {
  consumePairFragment,
  decodeBinaryMeterFrame,
  encodeLevelMeterFrame,
  isNewerSeq,
  nextCommandId,
} from '../types';

describe('JmRemote protocol utilities', () => {
  it('decodes valid binary meter frame and rejects invalid magic or truncated buffers', () => {
    const buf = encodeLevelMeterFrame(1, 10, [0.5, 0.25, 0.125, 1, -14]);
    const decoded = decodeBinaryMeterFrame(buf);
    expect(decoded).not.toBeNull();
    expect(decoded?.instanceShortId).toBe(1);
    expect(decoded?.seq).toBe(10);
    expect(decoded?.levels?.length).toBe(5);

    // Corrupt magic
    const bad = new Uint8Array(buf.slice(0));
    bad[0] = 0x00;
    expect(decodeBinaryMeterFrame(bad.buffer)).toBeNull();

    // Truncated
    expect(decodeBinaryMeterFrame(buf.slice(0, 10))).toBeNull();
  });

  it('handles 32-bit sequence wrap-around correctly', () => {
    expect(isNewerSeq(1, null)).toBe(true);
    expect(isNewerSeq(2, 1)).toBe(true);
    expect(isNewerSeq(1, 2)).toBe(false);
    expect(isNewerSeq(0, 0xffffffff)).toBe(true);
    expect(isNewerSeq(0xffffffff, 0)).toBe(false);
  });

  it('parses KV pair fragment and generates monotonic non-UUID command IDs', () => {
    const token = 'a1b2c3d4e5f60718293a4b5c6d7e8f90112233445566778899aabbccddeeff00';
    const parsed = consumePairFragment(`#v=1&pair=${token}&hub=hub-123`);
    expect(parsed).toEqual({ kind: 'pair', pairToken: token, hubId: 'hub-123' });
    expect(consumePairFragment(`pair=${token}`)).toEqual({ kind: 'pair', pairToken: token });
    expect(consumePairFragment('')).toBeNull();
    expect(consumePairFragment('#v=1&hub=hub-123')).toBeNull();

    const id1 = nextCommandId();
    const id2 = nextCommandId();
    expect(id1).not.toBe(id2);
  });

  it('flags pair tokens that are not 256-bit lowercase hex (the Token256 pattern)', () => {
    const token = 'a1b2c3d4e5f60718293a4b5c6d7e8f90112233445566778899aabbccddeeff00';
    for (const bad of [
      'deadbeef',
      token.toUpperCase(),
      `${token}0`,
      token.slice(1),
      '',
      'x'.repeat(64),
    ]) {
      expect(consumePairFragment(`#v=1&pair=${bad}`), bad).toEqual({ kind: 'malformed' });
    }
  });
});
