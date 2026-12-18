import { describe, expect, it } from 'vitest';
import { isStaleHomeScreenIcon } from '../homeScreen';

describe('isStaleHomeScreenIcon', () => {
  it('flags a Home Screen app that still runs under the status bar in portrait', () => {
    expect(isStaleHomeScreenIcon({ standalone: true, portrait: true, topInset: 59 })).toBe(true);
  });

  it('accepts a Home Screen app that starts below the status bar', () => {
    expect(isStaleHomeScreenIcon({ standalone: true, portrait: true, topInset: 0 })).toBe(false);
  });

  it('ignores browser tabs and landscape (no top inset to judge by)', () => {
    expect(isStaleHomeScreenIcon({ standalone: false, portrait: true, topInset: 59 })).toBe(false);
    expect(isStaleHomeScreenIcon({ standalone: true, portrait: false, topInset: 0 })).toBe(false);
  });
});
