// ZeroLimit in Demo Mode: what a ZeroLimit instance would send (snapshot, display texts, meters
// and waveform slices) without a hub or a plugin. Parameters and meter fields match the plugin
// (PluginProcessor::createParameterLayout, remote/ZeroLimitRemote.cpp). The "limiter" is a sketch:
// input peaks above the threshold become gain reduction, the threshold drop is made up and the
// output ceiling applied (L2 style), enough to watch the meters and the waveform react.

import { type DemoInstance, demoBypassParam, isDemoBypassed } from '../../core';
import type { InstanceSnapshot, ParamDescriptor, PublicInstanceInfo } from '../../protocol/types';
import { formatReleaseMs, gainDbFromNorm, releaseMsFromNorm, releaseNormFromMs } from './params';

export const DEMO_INSTANCE_ID = 'demo-zerolimit-1';
export const DEMO_SHORT_ID = 4;

export const DEMO_INFO: PublicInstanceInfo = {
  instanceId: DEMO_INSTANCE_ID,
  instanceShortId: DEMO_SHORT_ID,
  pluginType: 'zerolimit',
  pluginName: 'ZeroLimit',
  trackName: 'Stereo Out',
  trackColor: '#e5484d',
  bypassed: false,
  nickname: '',
  format: 'Demo',
  schemaHash: 'demo-zerolimit-v1',
};

/** Slices per level frame, as the plugin's kWaveformSlicesPerFrame. */
export const SLICES_PER_FRAME = 12;
const SLICE_HZ = 200;

/** meterLayout.levelFields of the plugin. */
export const ZEROLIMIT_LEVEL_FIELDS: readonly string[] = [
  'inPeakL',
  'inPeakR',
  'outPeakL',
  'outPeakR',
  'inRmsL',
  'inRmsR',
  'outRmsL',
  'outRmsR',
  'inMomentary',
  'outMomentary',
  'grDb',
  'wfCount',
  ...Array.from({ length: SLICES_PER_FRAME }, (_, i) => `wfPeak${i}`),
  ...Array.from({ length: SLICES_PER_FRAME }, (_, i) => `wfGr${i}`),
];

const sim = { lastTickSec: -1, sliceCarry: 0, grDb: 0 };

function resetSim() {
  sim.lastTickSec = -1;
  sim.sliceCarry = 0;
  sim.grDb = 0;
}

const gainParam = (id: string, name: string): ParamDescriptor => ({
  id,
  name,
  kind: 'float',
  minReal: -30,
  maxReal: 0,
  defaultNorm: 1,
  value: 1,
  unit: 'dB',
  displayText: '0.0',
});

const choice = (id: string, name: string, labels: string[], index: number): ParamDescriptor => ({
  id,
  name,
  kind: 'enum',
  defaultNorm: labels.length > 1 ? index / (labels.length - 1) : 0,
  value: labels.length > 1 ? index / (labels.length - 1) : 0,
  labels,
  displayText: labels[index],
});

const toggle = (id: string, name: string, on: boolean): ParamDescriptor => ({
  id,
  name,
  kind: 'bool',
  defaultNorm: on ? 1 : 0,
  value: on ? 1 : 0,
  displayText: on ? 'On' : 'Off',
});

export function createDemoSnapshot(): InstanceSnapshot {
  resetSim();
  return {
    instanceId: DEMO_INSTANCE_ID,
    instanceShortId: DEMO_SHORT_ID,
    schemaHash: 'demo-zerolimit-v1',
    compact: false,
    meterLayout: { levelFields: [...ZEROLIMIT_LEVEL_FIELDS], spectrumBins: 0 },
    params: [
      { ...gainParam('THRESHOLD', 'Threshold'), value: 0.8, displayText: '-6.0' },
      gainParam('OUTPUT_GAIN', 'Output Gain'),
      toggle('LINK', 'Link', false),
      toggle('AUTO_RELEASE', 'Auto Release', true),
      {
        id: 'RELEASE_MS',
        name: 'Release',
        kind: 'float',
        minReal: 0.01,
        maxReal: 1000,
        defaultNorm: releaseNormFromMs(1),
        value: releaseNormFromMs(1),
        unit: 'ms',
        displayText: '1.00',
      },
      choice('MODE', 'Mode', ['Single', 'Multi'], 1),
      choice('BAND_COUNT', 'Band Count', ['3 Band', '4 Band', '5 Band'], 0),
      choice('METERING_MODE', 'Metering Mode', ['Peak', 'RMS', 'Momentary'], 0),
      choice('DISPLAY_MODE', 'Display Mode', ['Metering', 'Waveform'], 1),
      demoBypassParam(),
    ],
    state: {},
  };
}

export function formatDemoDisplayText(paramId: string, norm: number): string {
  if (paramId === 'THRESHOLD' || paramId === 'OUTPUT_GAIN') return gainDbFromNorm(norm).toFixed(1);
  if (paramId === 'RELEASE_MS') return formatReleaseMs(releaseMsFromNorm(norm));
  if (paramId === 'MODE') return norm >= 0.5 ? 'Multi' : 'Single';
  if (paramId === 'BAND_COUNT')
    return ['3 Band', '4 Band', '5 Band'][Math.round(norm * 2)] ?? '3 Band';
  if (paramId === 'METERING_MODE')
    return ['Peak', 'RMS', 'Momentary'][Math.round(norm * 2)] ?? 'Peak';
  if (paramId === 'DISPLAY_MODE') return norm >= 0.5 ? 'Waveform' : 'Metering';
  return norm >= 0.5 ? 'On' : 'Off';
}

/** Input peak in dBFS at time `t`: a beat at 120 BPM over a slow swell, about -20..-2 dBFS. */
export function demoInputDb(t: number): number {
  const beat = Math.exp(-((t * 2) % 1) * 7);
  const offBeat = 0.6 * Math.exp(-((t * 2 + 0.5) % 1) * 12);
  const swell = 0.5 + 0.5 * Math.sin((2 * Math.PI * t) / 9);
  const texture = 1.2 * Math.sin(t * 37.1) * Math.sin(t * 5.3);
  return -21 + 5 * swell + 12 * beat + 5 * offBeat + texture;
}

const dbToGain = (db: number) => 10 ** (db / 20);

/** One level frame for ZEROLIMIT_LEVEL_FIELDS covering the slices since the last frame. */
export function demoFrame(
  tSec: number,
  thresholdDb: number,
  outputDb: number,
  dt: number,
): number[] {
  sim.sliceCarry += dt * SLICE_HZ;
  const count = Math.max(0, Math.min(SLICES_PER_FRAME, Math.floor(sim.sliceCarry)));
  sim.sliceCarry -= count;

  const peaks = new Array<number>(SLICES_PER_FRAME).fill(0);
  const grs = new Array<number>(SLICES_PER_FRAME).fill(0);
  let maxIn = -60;
  let maxGr = 0;
  for (let i = 0; i < count; i++) {
    const t = tSec - (count - 1 - i) / SLICE_HZ;
    const inDb = demoInputDb(t);
    const over = Math.max(0, inDb - thresholdDb);
    // Instant attack, ~60 ms release.
    sim.grDb = over > sim.grDb ? over : sim.grDb * Math.exp(-1 / (SLICE_HZ * 0.06));
    peaks[i] = dbToGain(inDb);
    grs[i] = sim.grDb;
    maxIn = Math.max(maxIn, inDb);
    maxGr = Math.max(maxGr, sim.grDb);
  }
  if (count === 0) {
    maxIn = demoInputDb(tSec);
    maxGr = sim.grDb;
  }
  const outDb = Math.min(0, maxIn - thresholdDb - maxGr) + outputDb;
  const spread = (db: number, k: number) => db - 0.4 + 0.4 * Math.sin(tSec * 3.3 + k);
  return [
    spread(maxIn, 0),
    spread(maxIn, 1),
    spread(outDb, 2),
    spread(outDb, 3),
    maxIn - 6,
    maxIn - 6.4,
    outDb - 5,
    outDb - 5.3,
    -14 + 3 * Math.sin(tSec * 0.7),
    -10 + 2 * Math.sin(tSec * 0.7),
    maxGr,
    count,
    ...peaks,
    ...grs,
  ];
}

export const zeroLimitDemo: DemoInstance = {
  info: DEMO_INFO,
  createSnapshot: createDemoSnapshot,
  formatDisplayText: formatDemoDisplayText,
  tick: ({ tSec, params }) => {
    const dt = sim.lastTickSec < 0 ? 1 / 30 : Math.min(0.2, tSec - sim.lastTickSec);
    sim.lastTickSec = tSec;
    // Bypassed: the input stays under a 0 dB threshold, so nothing is reduced and Out reads as In.
    if (isDemoBypassed(params)) {
      sim.grDb = 0;
      return { levels: demoFrame(tSec, 0, 0, dt) };
    }
    const thresholdDb = gainDbFromNorm(params.THRESHOLD?.value ?? 1);
    const outputDb = gainDbFromNorm(params.OUTPUT_GAIN?.value ?? 1);
    return { levels: demoFrame(tSec, thresholdDb, outputDb, dt) };
  },
};
