// ZeroComp in Demo Mode: what a ZeroComp instance would send (snapshot, display texts, meters and
// waveform slices) without a hub or a plugin. Parameters and meter fields match the plugin
// (PluginProcessor::createParameterLayout, remote/ZeroCompRemote.cpp). The compressor is a sketch:
// the static curve with attack / release smoothing, auto makeup and output gain.

import { type DemoInstance, demoBypassParam, isDemoBypassed } from '../../core';
import type { InstanceSnapshot, ParamDescriptor, PublicInstanceInfo } from '../../protocol/types';
import {
  ATTACK,
  autoMakeupDb,
  compressorOutputDb,
  formatMs,
  formatScHz,
  KNEE,
  MODES,
  OUTPUT,
  RATIO,
  RELEASE,
  SC_FREQ,
  SC_HPF_OFF_HZ,
  SC_LPF_OFF_HZ,
  SC_SLOPES,
  THRESHOLD,
} from './params';

export const DEMO_INSTANCE_ID = 'demo-zerocomp-1';
export const DEMO_SHORT_ID = 5;

export const DEMO_INFO: PublicInstanceInfo = {
  instanceId: DEMO_INSTANCE_ID,
  instanceShortId: DEMO_SHORT_ID,
  pluginType: 'zerocomp',
  pluginName: 'ZeroComp',
  trackName: 'Vocal',
  trackColor: '#8e4ec6',
  bypassed: false,
  nickname: '',
  format: 'Demo',
  schemaHash: 'demo-zerocomp-v1',
};

export const SLICES_PER_FRAME = 12;
const SLICE_HZ = 200;

/** meterLayout.levelFields of the plugin (the same names as ZeroLimit). */
export const ZEROCOMP_LEVEL_FIELDS: readonly string[] = [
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

const float = (
  id: string,
  name: string,
  range: { min: number; max: number; toNorm: (v: number) => number },
  value: number,
  unit: string,
  text: string,
): ParamDescriptor => ({
  id,
  name,
  kind: 'float',
  minReal: range.min,
  maxReal: range.max,
  defaultNorm: range.toNorm(value),
  value: range.toNorm(value),
  unit,
  displayText: text,
});

const choice = (
  id: string,
  name: string,
  labels: readonly string[],
  index: number,
): ParamDescriptor => ({
  id,
  name,
  kind: 'enum',
  defaultNorm: index / (labels.length - 1),
  value: index / (labels.length - 1),
  labels: [...labels],
  displayText: labels[index],
});

const toggle = (id: string, name: string, on: boolean): ParamDescriptor => ({
  id,
  name,
  kind: 'bool',
  defaultNorm: 0,
  value: on ? 1 : 0,
  displayText: on ? 'On' : 'Off',
});

export function createDemoSnapshot(): InstanceSnapshot {
  sim.lastTickSec = -1;
  sim.sliceCarry = 0;
  sim.grDb = 0;
  return {
    instanceId: DEMO_INSTANCE_ID,
    instanceShortId: DEMO_SHORT_ID,
    schemaHash: 'demo-zerocomp-v1',
    compact: false,
    meterLayout: { levelFields: [...ZEROCOMP_LEVEL_FIELDS], spectrumBins: 0 },
    params: [
      float('THRESHOLD', 'Threshold', THRESHOLD, -24, 'dB', '-24.0'),
      float('RATIO', 'Ratio', RATIO, 4, ':1', '4.0'),
      float('KNEE_DB', 'Knee', KNEE, 6, 'dB', '6.0'),
      float('ATTACK_MS', 'Attack', ATTACK, 10, 'ms', '10'),
      float('RELEASE_MS', 'Release', RELEASE, 100, 'ms', '100'),
      float('OUTPUT_GAIN', 'Output Gain', OUTPUT, 0, 'dB', '0.0'),
      toggle('AUTO_MAKEUP', 'Auto Makeup', false),
      toggle('SIDECHAIN', 'Side-Chain', false),
      float('SC_HPF_HZ', 'SC HPF', SC_FREQ, SC_HPF_OFF_HZ, 'Hz', 'OFF'),
      choice('SC_HPF_SLOPE', 'SC HPF Slope', SC_SLOPES, 1),
      float('SC_LPF_HZ', 'SC LPF', SC_FREQ, SC_LPF_OFF_HZ, 'Hz', 'OFF'),
      choice('SC_LPF_SLOPE', 'SC LPF Slope', SC_SLOPES, 1),
      choice('MODE', 'Mode', MODES, 0),
      choice('METERING_MODE', 'Metering Mode', ['Peak', 'RMS', 'Momentary'], 0),
      choice('DISPLAY_MODE', 'Display Mode', ['Metering', 'Waveform'], 0),
      demoBypassParam(),
    ],
    state: {},
  };
}

export function formatDemoDisplayText(paramId: string, norm: number): string {
  switch (paramId) {
    case 'THRESHOLD':
      return THRESHOLD.fromNorm(norm).toFixed(1);
    case 'RATIO':
      return RATIO.fromNorm(norm).toFixed(1);
    case 'KNEE_DB':
      return KNEE.fromNorm(norm).toFixed(1);
    case 'ATTACK_MS':
      return formatMs(ATTACK.fromNorm(norm));
    case 'RELEASE_MS':
      return formatMs(RELEASE.fromNorm(norm));
    case 'OUTPUT_GAIN':
      return OUTPUT.fromNorm(norm).toFixed(1);
    case 'SC_HPF_HZ': {
      const hz = SC_FREQ.fromNorm(norm);
      return formatScHz(hz, hz <= SC_HPF_OFF_HZ);
    }
    case 'SC_LPF_HZ': {
      const hz = SC_FREQ.fromNorm(norm);
      return formatScHz(hz, hz >= SC_LPF_OFF_HZ);
    }
    case 'SC_HPF_SLOPE':
    case 'SC_LPF_SLOPE':
      return SC_SLOPES[Math.round(norm * 3)] ?? '12';
    case 'MODE':
      return MODES[Math.round(norm * 3)] ?? 'VCA';
    case 'METERING_MODE':
      return ['Peak', 'RMS', 'Momentary'][Math.round(norm * 2)] ?? 'Peak';
    case 'DISPLAY_MODE':
      return norm >= 0.5 ? 'Waveform' : 'Metering';
    default:
      return norm >= 0.5 ? 'On' : 'Off';
  }
}

/** Input peak in dBFS at time `t`: a vocal-like phrase, about -40..-6 dBFS. */
export function demoInputDb(t: number): number {
  const syllable = Math.max(0, Math.sin(t * 9.1)) ** 0.6;
  const phrase = 0.5 + 0.5 * Math.sin((2 * Math.PI * t) / 6);
  const breath = t % 6 > 5.2 ? -18 : 0;
  return -34 + 18 * phrase + 10 * syllable + breath + 1.5 * Math.sin(t * 31.7);
}

const dbToGain = (db: number) => 10 ** (db / 20);

export interface DemoCompSettings {
  thresholdDb: number;
  ratio: number;
  kneeDb: number;
  attackMs: number;
  releaseMs: number;
  outputDb: number;
  makeup: boolean;
}

/** One level frame for ZEROCOMP_LEVEL_FIELDS covering the slices since the last frame. */
export function demoFrame(tSec: number, s: DemoCompSettings, dt: number): number[] {
  sim.sliceCarry += dt * SLICE_HZ;
  const count = Math.max(0, Math.min(SLICES_PER_FRAME, Math.floor(sim.sliceCarry)));
  sim.sliceCarry -= count;
  const attack = Math.exp(-1 / (SLICE_HZ * Math.max(0.0001, s.attackMs / 1000)));
  const release = Math.exp(-1 / (SLICE_HZ * Math.max(0.0001, s.releaseMs / 1000)));
  const peaks = new Array<number>(SLICES_PER_FRAME).fill(0);
  const grs = new Array<number>(SLICES_PER_FRAME).fill(0);
  let maxIn = -80;
  let maxGr = 0;
  for (let i = 0; i < Math.max(1, count); i++) {
    const t = tSec - (Math.max(1, count) - 1 - i) / SLICE_HZ;
    const inDb = demoInputDb(t);
    const target = inDb - compressorOutputDb(inDb, s.thresholdDb, s.ratio, s.kneeDb);
    const k = target > sim.grDb ? attack : release;
    sim.grDb = target + (sim.grDb - target) * k;
    if (i < count) {
      peaks[i] = dbToGain(inDb);
      grs[i] = sim.grDb;
    }
    maxIn = Math.max(maxIn, inDb);
    maxGr = Math.max(maxGr, sim.grDb);
  }
  const makeup = s.makeup ? autoMakeupDb(s.thresholdDb, s.ratio) : 0;
  const outDb = maxIn - maxGr + makeup + s.outputDb;
  const wob = (db: number, k: number) => db - 0.4 + 0.4 * Math.sin(tSec * 3.3 + k);
  return [
    wob(maxIn, 0),
    wob(maxIn, 1),
    wob(outDb, 2),
    wob(outDb, 3),
    maxIn - 6,
    maxIn - 6.4,
    outDb - 5,
    outDb - 5.3,
    maxIn - 8,
    outDb - 8,
    maxGr,
    count,
    ...peaks,
    ...grs,
  ];
}

export const zeroCompDemo: DemoInstance = {
  info: DEMO_INFO,
  createSnapshot: createDemoSnapshot,
  formatDisplayText: formatDemoDisplayText,
  tick: ({ tSec, params }) => {
    const dt = sim.lastTickSec < 0 ? 1 / 30 : Math.min(0.2, tSec - sim.lastTickSec);
    sim.lastTickSec = tSec;
    const v = (id: string, fallback: number) => params[id]?.value ?? fallback;
    // Bypassed: no reduction and no gain, so Out reads as In.
    const bypassed = isDemoBypassed(params);
    if (bypassed) sim.grDb = 0;
    return {
      levels: demoFrame(
        tSec,
        {
          thresholdDb: THRESHOLD.fromNorm(v('THRESHOLD', 1)),
          ratio: bypassed ? 1 : RATIO.fromNorm(v('RATIO', 0)),
          kneeDb: KNEE.fromNorm(v('KNEE_DB', 0.25)),
          attackMs: ATTACK.fromNorm(v('ATTACK_MS', ATTACK.toNorm(10))),
          releaseMs: RELEASE.fromNorm(v('RELEASE_MS', RELEASE.toNorm(100))),
          outputDb: bypassed ? 0 : OUTPUT.fromNorm(v('OUTPUT_GAIN', 0.5)),
          makeup: !bypassed && v('AUTO_MAKEUP', 0) >= 0.5,
        },
        dt,
      ),
    };
  },
};
