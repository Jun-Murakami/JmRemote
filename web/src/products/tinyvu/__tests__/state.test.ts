// readTinyVuState, the fit of the dials and typed reference levels.

import { describe, expect, it } from 'vitest';
import { parseLevelInput } from '../RefLevelControl';
import { readTinyVuState } from '../state';
import { centredPanelTop, fitMeters } from '../VuMeterPanel';

describe('readTinyVuState', () => {
  it('reads the channel count, stereo when missing or malformed', () => {
    expect(readTinyVuState({ numChannels: 1 })).toEqual({ numChannels: 1 });
    expect(readTinyVuState({ numChannels: 2 })).toEqual({ numChannels: 2 });
    expect(readTinyVuState(undefined)).toEqual({ numChannels: 2 });
    expect(readTinyVuState({ numChannels: '1' })).toEqual({ numChannels: 2 });
    expect(readTinyVuState({ numChannels: 6 })).toEqual({ numChannels: 2 });
  });
});

describe('fitMeters', () => {
  it('puts stereo dials side by side on a portrait phone, keeping the 200:110 aspect', () => {
    const fit = fitMeters(326, 600, false);
    expect(fit.gap).toBe(10);
    expect(fit.width).toBe(158);
    expect(fit.height).toBe(Math.floor((((326 - 10) / 2) * 110) / 200));
    expect(fit.width * 2 + fit.gap).toBeLessThanOrEqual(326);
  });

  it('puts stereo dials side by side in a wide area, bound by the height', () => {
    const fit = fitMeters(900, 220, false);
    expect(fit.height).toBe(220);
    expect(fit.width).toBe(400);
    expect(fit.width * 2 + fit.gap).toBeLessThanOrEqual(900);
  });

  it('gives a mono dial the whole area', () => {
    expect(fitMeters(326, 600, true)).toEqual({
      width: 326,
      height: Math.floor((326 * 110) / 200),
      gap: 0,
    });
  });

  it('draws nothing before the area has a size', () => {
    expect(fitMeters(0, 0, false).width).toBe(0);
  });
});

describe('centredPanelTop', () => {
  it('puts the panel in the vertical middle of the screen', () => {
    // Portrait phone: area from y = 120 to 832, panel 111 high, screen 844 high.
    const top = centredPanelTop(120, 712, 111, 844);
    expect(120 + top + 111 / 2).toBeCloseTo(844 / 2, 9);
  });

  it('stays inside the area when the screen is too low (a phone on its side)', () => {
    expect(centredPanelTop(124, 240, 237, 390)).toBe(0);
    expect(centredPanelTop(124, 240, 260, 390)).toBe(0);
  });

  it('never goes below the bottom of the area', () => {
    expect(centredPanelTop(-500, 600, 100, 844)).toBe(500);
  });
});

describe('parseLevelInput', () => {
  it('reads typed levels, snapped and clamped to the range', () => {
    expect(parseLevelInput('-14', -24, 0, 1)).toBe(-14);
    expect(parseLevelInput(' -20.4 dB', -24, 0, 1)).toBe(-20);
    expect(parseLevelInput('-40', -24, 0, 1)).toBe(-24);
  });

  it('takes a positive number as negative (number pads without a minus key)', () => {
    expect(parseLevelInput('18', -24, 0, 1)).toBe(-18);
  });

  it('ignores empty or meaningless input', () => {
    expect(parseLevelInput('', -24, 0, 1)).toBeNull();
    expect(parseLevelInput('-', -24, 0, 1)).toBeNull();
    expect(parseLevelInput('abc', -24, 0, 1)).toBeNull();
  });
});
