// TinyVU in Demo Mode: what a TinyVU instance would send (snapshot, display texts and its RMS
// levels in dBFS) without a hub or a plugin. Parameters and meter fields match the plugin
// (PluginProcessor::createParameterLayout, remote/TinyVuRemote.cpp). See src/core/demo/types.ts.

import { type DemoInstance, demoBypassParam, isDemoBypassed } from '../../core';
import type { InstanceSnapshot, PublicInstanceInfo, TinyVuState } from '../../protocol/types';

export const DEMO_INSTANCE_ID = 'demo-tinyvu-1';
export const DEMO_SHORT_ID = 3;

export const DEMO_INFO: PublicInstanceInfo = {
  instanceId: DEMO_INSTANCE_ID,
  instanceShortId: DEMO_SHORT_ID,
  pluginType: 'tinyvu',
  pluginName: 'TinyVU',
  trackName: 'Mix Bus',
  trackColor: '#30a46c',
  bypassed: false,
  nickname: '',
  format: 'Demo',
  schemaHash: 'demo-tinyvu-v1',
};

/** meterLayout.levelFields of the plugin: short-window RMS per channel in dBFS. */
export const TINYVU_LEVEL_FIELDS = ['rmsDbL', 'rmsDbR'];

const REF_MIN = -24;
const REF_MAX = 0;

export function createDemoSnapshot(): InstanceSnapshot {
  const state: TinyVuState = { numChannels: 2 };
  return {
    instanceId: DEMO_INSTANCE_ID,
    instanceShortId: DEMO_SHORT_ID,
    schemaHash: 'demo-tinyvu-v1',
    compact: false,
    meterLayout: { levelFields: TINYVU_LEVEL_FIELDS, spectrumBins: 0 },
    params: [
      {
        id: 'REFERENCE_LEVEL',
        name: 'Reference Level',
        kind: 'float',
        minReal: REF_MIN,
        maxReal: REF_MAX,
        defaultNorm: 0.25,
        value: 0.25,
        unit: 'dBFS',
        displayText: '-18',
      },
      {
        id: 'THEME',
        name: 'Theme',
        kind: 'enum',
        defaultNorm: 0,
        value: 0,
        labels: ['Dark', 'Light'],
        displayText: 'Dark',
      },
      demoBypassParam(),
    ],
    state: { ...state },
  };
}

export function formatDemoDisplayText(paramId: string, norm: number): string {
  if (paramId === 'REFERENCE_LEVEL')
    return String(Math.round(REF_MIN + norm * (REF_MAX - REF_MIN)));
  if (paramId === 'THEME') return norm >= 0.5 ? 'Light' : 'Dark';
  return norm >= 0.5 ? 'On' : 'Off';
}

/**
 * One level frame (rmsDbL, rmsDbR): music at about -27..-17 dBFS with a beat at 120 BPM and a
 * swell every 8 s, plus a louder passage at the top of each swell that drives the needle past
 * +3 VU at the default -18 dBFS reference, so the peak lamps light now and then.
 */
export function demoLevels(tSec: number): [number, number] {
  const beatPhase = (tSec * 2) % 1;
  const pulse = Math.exp(-beatPhase * 6);
  const swell = 0.5 + 0.5 * Math.sin((2 * Math.PI * tSec) / 8);
  const inSwell = tSec % 8;
  const hit = inSwell >= 1.8 && inSwell < 2.6 ? 6 : 0;
  const texture = 0.8 * Math.sin(tSec * 5.3) + 0.5 * Math.sin(tSec * 11.7);
  const left = -27 + 6 * swell + 5 * pulse + hit + texture;
  const right = left - 1.2 + 0.8 * Math.sin(tSec * 1.7);
  return [left, right];
}

export const tinyVuDemo: DemoInstance = {
  info: DEMO_INFO,
  createSnapshot: createDemoSnapshot,
  formatDisplayText: formatDemoDisplayText,
  // Bypassed, the plugin stops measuring and the needle falls.
  tick: ({ tSec, params }) => ({
    levels: isDemoBypassed(params) ? [-120, -120] : demoLevels(tSec),
  }),
};
