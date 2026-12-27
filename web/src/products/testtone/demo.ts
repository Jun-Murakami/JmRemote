// TestTone in Demo Mode: what a TestTone instance would send (snapshot and display texts), without
// a hub or a plugin. The plugin sends no meters, so there is nothing to tick.

import { type DemoInstance, demoBypassParam } from '../../core';
import type { InstanceSnapshot, PublicInstanceInfo, TestToneState } from '../../protocol/types';
import { FREQ, FREQ_DEFAULT, FREQ_MAX, FREQ_MIN, LEVEL, LEVEL_DEFAULT, TONE_TYPES } from './params';

export const DEMO_INSTANCE_ID = 'demo-testtone-1';
export const DEMO_SHORT_ID = 7;

export const DEMO_INFO: PublicInstanceInfo = {
  instanceId: DEMO_INSTANCE_ID,
  instanceShortId: DEMO_SHORT_ID,
  pluginType: 'testtone',
  pluginName: 'TestTone',
  trackName: 'Test Tone',
  trackColor: '#e5484d',
  bypassed: false,
  nickname: '',
  format: 'Demo',
  schemaHash: 'demo-testtone-v1',
};

export function createDemoSnapshot(): InstanceSnapshot {
  const state: TestToneState = { numChannels: 2 };
  return {
    instanceId: DEMO_INSTANCE_ID,
    instanceShortId: DEMO_SHORT_ID,
    schemaHash: 'demo-testtone-v1',
    compact: false,
    meterLayout: { levelFields: [], spectrumBins: 0 },
    params: [
      {
        id: 'TONE_TYPE',
        name: 'Tone Type',
        kind: 'enum',
        defaultNorm: 0,
        value: 0,
        labels: [...TONE_TYPES],
        displayText: 'Sine',
      },
      {
        id: 'FREQUENCY',
        name: 'Frequency',
        kind: 'float',
        minReal: FREQ_MIN,
        maxReal: FREQ_MAX,
        defaultNorm: FREQ.toNorm(FREQ_DEFAULT),
        value: FREQ.toNorm(FREQ_DEFAULT),
        unit: 'Hz',
        displayText: '1000.0',
      },
      {
        id: 'DBFS',
        name: 'Level',
        kind: 'float',
        minReal: -90,
        maxReal: 0,
        defaultNorm: LEVEL.toNorm(LEVEL_DEFAULT),
        value: LEVEL.toNorm(LEVEL_DEFAULT),
        unit: 'dB',
        displayText: '-18.0',
      },
      { id: 'ON', name: 'On', kind: 'bool', defaultNorm: 0, value: 0, displayText: 'Off' },
      { id: 'CH_L', name: 'Channel L', kind: 'bool', defaultNorm: 1, value: 1, displayText: 'On' },
      { id: 'CH_R', name: 'Channel R', kind: 'bool', defaultNorm: 1, value: 1, displayText: 'On' },
      demoBypassParam(),
    ],
    state: { ...state },
  };
}

export function formatDemoDisplayText(paramId: string, norm: number): string {
  switch (paramId) {
    case 'TONE_TYPE':
      return TONE_TYPES[norm >= 0.5 ? 1 : 0];
    case 'FREQUENCY':
      return FREQ.fromNorm(norm).toFixed(1);
    case 'DBFS':
      return LEVEL.fromNorm(norm).toFixed(1);
    default:
      return norm >= 0.5 ? 'On' : 'Off';
  }
}

export const testToneDemo: DemoInstance = {
  info: DEMO_INFO,
  createSnapshot: createDemoSnapshot,
  formatDisplayText: formatDemoDisplayText,
};
