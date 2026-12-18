import { describe, expect, it } from 'vitest';
import { safeTrackColor } from '../../design';
import type { PublicInstanceInfo } from '../../protocol/types';
import { instanceLabel } from '../instanceLabel';

const base: PublicInstanceInfo = {
  instanceId: 'i-1',
  instanceShortId: 7,
  pluginType: 'mixcompare',
  pluginName: 'MixCompare',
  trackName: '',
  nickname: '',
  format: 'VST3',
  schemaHash: 'mc',
};

describe('instanceLabel', () => {
  it('puts the DAW track first and the plugin under it', () => {
    expect(instanceLabel({ ...base, trackName: 'Vocal', trackColor: '#e5484d' })).toEqual({
      primary: 'Vocal',
      secondary: 'MixCompare ・ VST3',
      track: 'Vocal',
      trackColor: '#e5484d',
    });
  });

  it('prefers a nickname set inside the plugin over the track name', () => {
    expect(instanceLabel({ ...base, trackName: 'Vocal', nickname: 'Lead Ref' }).primary).toBe(
      'Lead Ref',
    );
  });

  it('falls back to the plugin name and short id without a track name', () => {
    expect(instanceLabel({ ...base, trackName: '   ' })).toEqual({
      primary: 'MixCompare',
      secondary: 'VST3 ・ #7',
      trackColor: undefined,
    });
  });

  it('uses the plugin type when the plugin has no name', () => {
    expect(instanceLabel({ ...base, pluginName: '' }).primary).toBe('mixcompare');
  });
});

describe('safeTrackColor', () => {
  it('passes only lower-case #rrggbb', () => {
    expect(safeTrackColor('#3e63dd')).toBe('#3e63dd');
    for (const bad of [
      '#3E63DD',
      '#3e63d',
      '#3e63dd00',
      'red',
      '3e63dd',
      '#3e63dd;background:url(https://example.invalid/x)',
      '',
      undefined,
      null,
    ]) {
      expect(safeTrackColor(bad)).toBeUndefined();
    }
  });

  it('keeps an invalid colour out of the label', () => {
    expect(instanceLabel({ ...base, trackName: 'Vocal', trackColor: 'red' }).trackColor).toBe(
      undefined,
    );
  });
});
