import { describe, expect, it } from 'vitest';
import { normalizePairCode } from '../pairCode';

describe('normalizePairCode', () => {
  it('accepts the code as the hub window shows it, in any case, with or without the hyphen', () => {
    expect(normalizePairCode('4F7K-9QX2')).toBe('4F7K9QX2');
    expect(normalizePairCode('4f7k9qx2')).toBe('4F7K9QX2');
    expect(normalizePairCode(' 4f7k 9qx2 ')).toBe('4F7K9QX2');
  });

  it('reads O, I and L as 0, 1 and 1 (Crockford base32)', () => {
    expect(normalizePairCode('4F7K-9QXO')).toBe('4F7K9QX0');
    expect(normalizePairCode('IL23-4567')).toBe('11234567');
  });

  it('rejects other characters and wrong lengths', () => {
    expect(normalizePairCode('4F7K-9QXU')).toBeNull();
    expect(normalizePairCode('4F7K-9QX')).toBeNull();
    expect(normalizePairCode('4F7K-9QX22')).toBeNull();
    expect(normalizePairCode('4F7K-9QX!')).toBeNull();
    expect(normalizePairCode('')).toBeNull();
  });
});
