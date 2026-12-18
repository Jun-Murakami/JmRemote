// decodeBinaryMeterFrame against protocol/fixtures/binary.

import { describe, expect, it } from 'vitest';
import { decodeBinaryMeterFrame, encodeLevelMeterFrame } from '../types';
import { hexToArrayBuffer, listFixtures } from './protocolFixtures';

interface ValidBinaryFixture {
  description: string;
  hex: string;
  expect: {
    frameType: number;
    instanceShortId: number;
    seq: number;
    payloadBytes: number;
    levels?: number[];
    spectrum?: number[];
  };
}

interface InvalidBinaryFixture {
  description: string;
  hex: string;
  rejectedBy: ('hub' | 'client')[];
}

const valid = listFixtures('binary/valid').map((f) => ({
  name: f.name,
  fixture: JSON.parse(f.text) as ValidBinaryFixture,
}));
const invalid = listFixtures('binary/invalid').map((f) => ({
  name: f.name,
  fixture: JSON.parse(f.text) as InvalidBinaryFixture,
}));
const rejectedByClient = invalid.filter(({ fixture }) => fixture.rejectedBy.includes('client'));

describe('binary meter frames', () => {
  it('has fixtures', () => {
    expect(valid.length).toBeGreaterThan(0);
    expect(rejectedByClient.length).toBeGreaterThan(0);
  });

  it.each(valid)('decodes $name', ({ fixture }) => {
    const decoded = decodeBinaryMeterFrame(hexToArrayBuffer(fixture.hex));
    expect(decoded).not.toBeNull();
    if (!decoded) return;
    const want = fixture.expect;
    expect(decoded.frameType).toBe(want.frameType);
    expect(decoded.instanceShortId).toBe(want.instanceShortId);
    expect(decoded.seq).toBe(want.seq);

    if (want.levels) {
      expect(decoded.levels).toBeDefined();
      expect(decoded.spectrum).toBeUndefined();
      // float32 values compared exactly (the fixtures only use exactly representable values).
      expect(Array.from(decoded.levels ?? [])).toEqual(want.levels.map((x) => Math.fround(x)));
      expect((decoded.levels?.length ?? 0) * 4).toBe(want.payloadBytes);
    }
    if (want.spectrum) {
      expect(decoded.spectrum).toBeDefined();
      expect(decoded.levels).toBeUndefined();
      expect(Array.from(decoded.spectrum ?? [])).toEqual(want.spectrum);
      expect(decoded.spectrum?.length).toBe(want.payloadBytes);
    }
    expect(want.levels || want.spectrum, 'fixture must expect levels or spectrum').toBeTruthy();
  });

  it.each(rejectedByClient)('rejects $name', ({ fixture }) => {
    expect(decodeBinaryMeterFrame(hexToArrayBuffer(fixture.hex))).toBeNull();
  });

  // Demo Mode feeds its meters through the decoder with frames from encodeLevelMeterFrame().
  const levelFrames = valid.filter(({ fixture }) => fixture.expect.levels !== undefined);
  it.each(levelFrames)('encodeLevelMeterFrame reproduces $name', ({ fixture }) => {
    const { instanceShortId, seq, levels = [] } = fixture.expect;
    const bytes = new Uint8Array(encodeLevelMeterFrame(instanceShortId, seq, levels));
    const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    expect(hex).toBe(fixture.hex.toLowerCase());
  });
});
