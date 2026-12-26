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
  it('names the plugin, with the DAW track and the format under it', () => {
    expect(instanceLabel({ ...base, trackName: 'Vocal', trackColor: '#e5484d' })).toEqual({
      pluginName: 'MixCompare',
      track: 'Vocal',
      placeholder: false,
      shortId: '#7',
      format: 'VST3',
      trackColor: '#e5484d',
    });
  });

  it('prefers a nickname set inside the plugin over the track name', () => {
    expect(instanceLabel({ ...base, trackName: 'Vocal', nickname: 'Lead Ref' }).track).toBe(
      'Lead Ref',
    );
  });

  it('says there is no track name, with the short id instead of the instance id', () => {
    for (const trackName of ['', '   ']) {
      const label = instanceLabel({ ...base, trackName });
      expect(label).toEqual({
        pluginName: 'MixCompare',
        track: '(No Track Name #7)',
        placeholder: true,
        shortId: '#7',
        format: 'VST3',
        trackColor: undefined,
      });
      expect(JSON.stringify(label)).not.toContain(base.instanceId);
    }
  });

  it('has the preset name of a synth, and none for the others', () => {
    expect(instanceLabel({ ...base, presetName: 'Soft Pad' }).presetName).toBe('Soft Pad');
    expect(instanceLabel(base).presetName).toBeUndefined();
  });

  it('uses the plugin type when the plugin has no name', () => {
    expect(instanceLabel({ ...base, pluginName: '' }).pluginName).toBe('mixcompare');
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
