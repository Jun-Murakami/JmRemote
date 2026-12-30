// ZeroGate in Demo Mode: what a ZeroGate instance would send (snapshot, display texts, meters and
// waveform slices) without a hub or a plugin. Parameters and meter fields match the plugin
// (PluginProcessor::createParameterLayout, remote/ZeroGateRemote.cpp). The gate follows
// dsp/Gate.cpp at the slices' rate: threshold with hysteresis, hold, and attack / release.

import { type DemoInstance, demoBypassParam, isDemoBypassed, isOn } from '../../core';
import type { InstanceSnapshot, ParamDescriptor, PublicInstanceInfo } from '../../protocol/types';
import { formatScHz, SC_FREQ, SC_HPF_OFF_HZ, SC_LPF_OFF_HZ, SC_SLOPES } from '../zerocomp/params';
import {
  ATTACK,
  formatMs,
  formatRatio,
  type GateCurve,
  gateReductionDb,
  HOLD,
  HYSTERESIS,
  KNEE,
  MODES,
  OUTPUT,
  RANGE,
  RATIO,
  RELEASE,
  THRESHOLD,
} from './params';

export const DEMO_INSTANCE_ID = 'demo-zerogate-1';
export const DEMO_SHORT_ID = 11;

export const DEMO_INFO: PublicInstanceInfo = {
  instanceId: DEMO_INSTANCE_ID,
  instanceShortId: DEMO_SHORT_ID,
  pluginType: 'zerogate',
  pluginName: 'ZeroGate',
  trackName: 'Snare',
  trackColor: '#e54666',
  bypassed: false,
  nickname: '',
  format: 'Demo',
  schemaHash: 'demo-zerogate-v1',
};

export const SLICES_PER_FRAME = 12;
const SLICE_HZ = 200;
const SLICE_MS = 1000 / SLICE_HZ;

/** meterLayout.levelFields of the plugin. */
export const ZEROGATE_LEVEL_FIELDS: readonly string[] = [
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
  'detectorDb',
  'wfCount',
  ...Array.from({ length: SLICES_PER_FRAME }, (_, i) => `wfPeak${i}`),
  ...Array.from({ length: SLICES_PER_FRAME }, (_, i) => `wfGr${i}`),
];

const newSim = () => ({
  lastTickSec: -1,
  sliceCarry: 0,
  grDb: 0,
  open: false,
  quietMs: 0,
  /** A ducker keeps the highest level since it opened. */
  heldDb: -120,
});
let sim = newSim();

const float = (
  id: string,
  name: string,
  range: { min: number; max: number; toNorm: (v: number) => number },
  value: number,
  unit: string,
  text: string,
  defaultValue = value,
): ParamDescriptor => ({
  id,
  name,
  kind: 'float',
  minReal: range.min,
  maxReal: range.max,
  defaultNorm: range.toNorm(defaultValue),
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

const toggle = (id: string, name: string): ParamDescriptor => ({
  id,
  name,
  kind: 'bool',
  defaultNorm: 0,
  value: 0,
  displayText: 'Off',
});

export function createDemoSnapshot(): InstanceSnapshot {
  sim = newSim();
  return {
    instanceId: DEMO_INSTANCE_ID,
    instanceShortId: DEMO_SHORT_ID,
    schemaHash: 'demo-zerogate-v1',
    compact: false,
    meterLayout: { levelFields: [...ZEROGATE_LEVEL_FIELDS], spectrumBins: 0 },
    params: [
      choice('MODE', 'Mode', MODES, 0),
      float('THRESHOLD', 'Threshold', THRESHOLD, -30, 'dB', '-30.0', THRESHOLD.min),
      float('RATIO', 'Ratio', RATIO, 4, ':1', '4.0'),
      float('RANGE_DB', 'Range', RANGE, -40, 'dB', '-40.0'),
      float('HYSTERESIS_DB', 'Hysteresis', HYSTERESIS, 6, 'dB', '6.0'),
      float('KNEE_DB', 'Knee', KNEE, 6, 'dB', '6.0'),
      float('ATTACK_MS', 'Attack', ATTACK, 1, 'ms', '1.0'),
      float('HOLD_MS', 'Hold', HOLD, 50, 'ms', '50'),
      float('RELEASE_MS', 'Release', RELEASE, 100, 'ms', '100'),
      float('OUTPUT_GAIN', 'Output Gain', OUTPUT, 0, 'dB', '0.0'),
      toggle('SIDECHAIN', 'Sidechain'),
      float('SC_HPF_HZ', 'SC HPF', SC_FREQ, SC_HPF_OFF_HZ, 'Hz', 'OFF'),
      choice('SC_HPF_SLOPE', 'SC HPF Slope', SC_SLOPES, 1),
      float('SC_LPF_HZ', 'SC LPF', SC_FREQ, SC_LPF_OFF_HZ, 'Hz', 'OFF'),
      choice('SC_LPF_SLOPE', 'SC LPF Slope', SC_SLOPES, 1),
      toggle('SC_LISTEN', 'SC Listen'),
      choice('METERING_MODE', 'Metering Mode', ['Peak', 'RMS', 'Momentary'], 0),
      choice('DISPLAY_MODE', 'Display Mode', ['Metering', 'Waveform'], 1),
      demoBypassParam(),
    ],
    state: {},
  };
}

export function formatDemoDisplayText(paramId: string, norm: number): string {
  switch (paramId) {
    case 'MODE':
      return norm >= 0.5 ? 'Duck' : 'Gate';
    case 'THRESHOLD':
      return THRESHOLD.fromNorm(norm).toFixed(1);
    case 'RATIO':
      return formatRatio(RATIO.fromNorm(norm));
    case 'RANGE_DB':
      return RANGE.fromNorm(norm).toFixed(1);
    case 'HYSTERESIS_DB':
      return HYSTERESIS.fromNorm(norm).toFixed(1);
    case 'KNEE_DB':
      return KNEE.fromNorm(norm).toFixed(1);
    case 'ATTACK_MS':
      return formatMs(ATTACK.fromNorm(norm));
    case 'HOLD_MS':
      return formatMs(HOLD.fromNorm(norm));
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
    case 'METERING_MODE':
      return ['Peak', 'RMS', 'Momentary'][Math.round(norm * 2)] ?? 'Peak';
    case 'DISPLAY_MODE':
      return norm >= 0.5 ? 'Waveform' : 'Metering';
    default:
      return norm >= 0.5 ? 'On' : 'Off';
  }
}

/** Input peak in dBFS at time `t`: a snare (a strong hit, then a ghost note) over the kit's bleed. */
export function demoInputDb(t: number): number {
  const beat = t % 1.2;
  const hit = beat < 0.8 ? -7 - 95 * beat : -120;
  const ghost = beat >= 0.8 ? -20 - 130 * (beat - 0.8) : -120;
  const bleed = -47 + 5 * Math.sin(t * 13.7) + 3 * Math.sin(t * 41.3);
  return Math.max(hit, ghost, bleed);
}

const dbToGain = (db: number) => 10 ** (db / 20);

export interface DemoGateSettings extends GateCurve {
  hysteresisDb: number;
  attackMs: number;
  holdMs: number;
  releaseMs: number;
  outputDb: number;
}

/** The gate for one slice whose detector reads `levelDb`; returns the reduction in dB. */
function step(levelDb: number, s: DemoGateSettings): number {
  sim.quietMs = levelDb >= s.thresholdDb - s.hysteresisDb ? 0 : sim.quietMs + SLICE_MS;
  if (levelDb >= s.thresholdDb) sim.open = true;
  else if (sim.quietMs >= s.holdMs) sim.open = false;
  sim.heldDb = sim.open ? Math.max(sim.heldDb, levelDb) : -120;
  const closed = s.duck || !sim.open;
  const target = closed ? gateReductionDb(s.duck ? sim.heldDb : levelDb, s) : 0;
  // A gate opens with Attack and closes with Release; a ducker the other way round.
  const goingDown = target > sim.grDb;
  const ms = goingDown === s.duck ? s.attackMs : s.releaseMs;
  sim.grDb = target + (sim.grDb - target) * Math.exp(-SLICE_MS / Math.max(0.01, ms));
  if (Math.abs(sim.grDb - target) < 0.01) sim.grDb = target;
  return sim.grDb;
}

/** One level frame for ZEROGATE_LEVEL_FIELDS covering the slices since the last frame. */
export function demoFrame(tSec: number, s: DemoGateSettings, dt: number): number[] {
  sim.sliceCarry += dt * SLICE_HZ;
  const count = Math.max(0, Math.min(SLICES_PER_FRAME, Math.floor(sim.sliceCarry)));
  sim.sliceCarry -= count;
  const peaks = new Array<number>(SLICES_PER_FRAME).fill(0);
  const grs = new Array<number>(SLICES_PER_FRAME).fill(0);
  let maxIn = -80;
  let maxOut = -80;
  let maxGr = 0;
  let detectorDb = -120;
  for (let i = 0; i < Math.max(1, count); i++) {
    const t = tSec - (Math.max(1, count) - 1 - i) / SLICE_HZ;
    const inDb = demoInputDb(t);
    const grDb = step(inDb, s);
    if (i < count) {
      peaks[i] = dbToGain(inDb);
      grs[i] = grDb;
    }
    detectorDb = inDb;
    maxIn = Math.max(maxIn, inDb);
    maxOut = Math.max(maxOut, inDb - grDb + s.outputDb);
    maxGr = Math.max(maxGr, grDb);
  }
  const wob = (db: number, k: number) => Math.max(-80, db - 0.4 + 0.4 * Math.sin(tSec * 3.3 + k));
  return [
    wob(maxIn, 0),
    wob(maxIn, 1),
    wob(maxOut, 2),
    wob(maxOut, 3),
    Math.max(-80, maxIn - 6),
    Math.max(-80, maxIn - 6.4),
    Math.max(-80, maxOut - 6),
    Math.max(-80, maxOut - 6.4),
    maxIn - 9,
    maxOut - 9,
    maxGr,
    detectorDb,
    count,
    ...peaks,
    ...grs,
  ];
}

export const zeroGateDemo: DemoInstance = {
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
          duck: isOn(v('MODE', 0)),
          thresholdDb: bypassed ? THRESHOLD.min : THRESHOLD.fromNorm(v('THRESHOLD', 0)),
          ratio: RATIO.fromNorm(v('RATIO', RATIO.toNorm(4))),
          rangeDb: RANGE.fromNorm(v('RANGE_DB', 0.5)),
          hysteresisDb: HYSTERESIS.fromNorm(v('HYSTERESIS_DB', 0.25)),
          kneeDb: KNEE.fromNorm(v('KNEE_DB', 0.25)),
          attackMs: ATTACK.fromNorm(v('ATTACK_MS', ATTACK.toNorm(1))),
          holdMs: HOLD.fromNorm(v('HOLD_MS', HOLD.toNorm(50))),
          releaseMs: RELEASE.fromNorm(v('RELEASE_MS', RELEASE.toNorm(100))),
          outputDb: bypassed ? 0 : OUTPUT.fromNorm(v('OUTPUT_GAIN', 0.5)),
        },
        dt,
      ),
    };
  },
};
