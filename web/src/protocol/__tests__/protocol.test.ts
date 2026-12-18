import { describe, expect, it } from 'vitest';
import { buildDemoMeterFrame, DEMO_SHORT_ID } from '../demoMock';
import {
  consumePairFragment,
  decodeBinaryMeterFrame,
  isNewerSeq,
  nextCommandId,
} from '../types';

describe('JmRemote protocol utilities', () => {
  it('decodes valid binary meter frame and rejects invalid magic or truncated buffers', () => {
    const buf = buildDemoMeterFrame(10, 1.5, true);
    const decoded = decodeBinaryMeterFrame(buf);
    expect(decoded).not.toBeNull();
    expect(decoded?.instanceShortId).toBe(DEMO_SHORT_ID);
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
    const parsed = consumePairFragment('#v=1&pair=deadbeef&hub=hub-123');
    expect(parsed).toEqual({ pairToken: 'deadbeef', hubId: 'hub-123' });
    expect(consumePairFragment('')).toBeNull();

    const id1 = nextCommandId();
    const id2 = nextCommandId();
    expect(id1).not.toBe(id2);
  });
});
