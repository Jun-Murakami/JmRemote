// ZeroEQ in Demo Mode: what a ZeroEQ instance would send (snapshot, display texts, meters and the
// Pre / Post spectrum) without a hub or a plugin. Parameters and meter fields match the plugin
// (PluginProcessor::createParameterLayout, remote/ZeroEQRemote.cpp). The spectrum is a drifting
// pink-ish noise with a few partials; Post is Pre through the EQ curve and the output gain.

import { type DemoInstance, demoBypassParam, isDemoBypassed } from '../../core';
import {
  type InstanceSnapshot,
  type ParamDescriptor,
  type PublicInstanceInfo,
  spectrumDbToByte,
} from '../../protocol/types';
import {
  ANALYZER_MODES,
  BANDS,
  bandParamId,
  choiceIndex,
  choiceNorm,
  EQ_DB_RANGE_DEFAULT_IDX,
  EQ_DB_RANGES,
  FREQ,
  GAIN,
  OUTPUT,
  Q,
  SLOPE_VALUES_DB,
} from './bands';
import { type BandCurveState, sampleCurveDb } from './eqCurve';

export const DEMO_INSTANCE_ID = 'demo-zeroeq-1';
export const DEMO_SHORT_ID = 6;

export const DEMO_INFO: PublicInstanceInfo = {
  instanceId: DEMO_INSTANCE_ID,
  instanceShortId: DEMO_SHORT_ID,
  pluginType: 'zeroeq',
  pluginName: 'ZeroEQ',
  trackName: 'Mix Bus',
  trackColor: '#30a46c',
  bypassed: false,
  nickname: '',
  format: 'Demo',
  schemaHash: 'demo-zeroeq-v1',
};

/** meterLayout.levelFields of the plugin (the same names as ZeroComp / ZeroLimit, no GR). */
export const ZEROEQ_LEVEL_FIELDS: readonly string[] = [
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
];
export const SPECTRUM_BINS = 256;
const SAMPLE_RATE = 48000;
const RANGE_LABELS = EQ_DB_RANGES.map((v) => `+/-${v} dB`);
const SLOPE_LABELS = SLOPE_VALUES_DB.map((v) => `${v} dB/oct`);

/** Bin centre frequencies: 20 Hz .. min(22 kHz, Nyquist), log spaced (Analyzer's display bins). */
const BIN_MAX_HZ = Math.min(22000, SAMPLE_RATE / 2);
const BIN_HZ = Array.from(
  { length: SPECTRUM_BINS },
  (_, i) => 20 * (BIN_MAX_HZ / 20) ** (i / (SPECTRUM_BINS - 1)),
);

const sim = { resetPending: false, smooth: new Float32Array(SPECTRUM_BINS).fill(-90) };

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
  defaultNorm: choiceNorm(index, labels.length),
  value: choiceNorm(index, labels.length),
  labels: [...labels],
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

/** A few bands moved from their defaults so the demo curve has a shape. */
const DEMO_SHAPE: Record<number, { gainDb?: number; on?: boolean; freqHz?: number }> = {
  1: { on: true, freqHz: 40 },
  3: { gainDb: 2.5 },
  5: { gainDb: -3 },
  7: { gainDb: 1.5 },
  9: { gainDb: 2 },
};

function bandParams(): ParamDescriptor[] {
  return BANDS.flatMap((d) => {
    const shape = DEMO_SHAPE[d.index] ?? {};
    const freq = shape.freqHz ?? d.defaultHz;
    const gain = shape.gainDb ?? 0;
    const name = `Band ${d.index + 1}`;
    return [
      toggle(bandParamId.on(d.index), `${name} On`, shape.on ?? d.defaultOn),
      float(bandParamId.freq(d.index), `${name} Freq`, FREQ, freq, 'Hz', `${Math.round(freq)} Hz`),
      float(bandParamId.gain(d.index), `${name} Gain`, GAIN, gain, 'dB', `${gain.toFixed(1)} dB`),
      float(bandParamId.q(d.index), `${name} Q`, Q, d.defaultQ, '', d.defaultQ.toFixed(2)),
      choice(bandParamId.slope(d.index), `${name} Slope`, SLOPE_LABELS, d.defaultSlopeIdx),
    ];
  });
}

export function createDemoSnapshot(): InstanceSnapshot {
  sim.resetPending = false;
  sim.smooth.fill(-90);
  return {
    instanceId: DEMO_INSTANCE_ID,
    instanceShortId: DEMO_SHORT_ID,
    schemaHash: 'demo-zeroeq-v1',
    compact: false,
    meterLayout: { levelFields: [...ZEROEQ_LEVEL_FIELDS], spectrumBins: SPECTRUM_BINS },
    params: [
      demoBypassParam(),
      float('OUTPUT_GAIN', 'Output', OUTPUT, 0, 'dB', '0.0 dB'),
      choice('ANALYZER_MODE', 'Analyzer', ANALYZER_MODES, 3),
      choice('EQ_DB_RANGE', 'EQ Range', RANGE_LABELS, EQ_DB_RANGE_DEFAULT_IDX),
      ...bandParams(),
    ],
    state: {},
  };
}

export function formatDisplayText(paramId: string, norm: number): string {
  if (paramId === 'OUTPUT_GAIN') return `${OUTPUT.fromNorm(norm).toFixed(1)} dB`;
  if (paramId === 'BYPASS') return norm >= 0.5 ? 'On' : 'Off';
  if (paramId === 'ANALYZER_MODE') return ANALYZER_MODES[choiceIndex(norm, ANALYZER_MODES.length)];
  if (paramId === 'EQ_DB_RANGE') return RANGE_LABELS[choiceIndex(norm, RANGE_LABELS.length)];
  const m = /^BAND\d+_(ON|FREQ|GAIN|Q|SLOPE)$/.exec(paramId);
  switch (m?.[1]) {
    case 'ON':
      return norm >= 0.5 ? 'On' : 'Off';
    case 'FREQ':
      return `${Math.round(FREQ.fromNorm(norm))} Hz`;
    case 'GAIN':
      return `${GAIN.fromNorm(norm).toFixed(1)} dB`;
    case 'Q':
      return Q.fromNorm(norm).toFixed(2);
    case 'SLOPE':
      return SLOPE_LABELS[choiceIndex(norm, SLOPE_LABELS.length)];
    default:
      return norm.toFixed(2);
  }
}

function curveStates(params: Readonly<Record<string, ParamDescriptor>>): BandCurveState[] {
  const v = (id: string, fallback: number) => params[id]?.value ?? fallback;
  return BANDS.map((d) => ({
    on: v(bandParamId.on(d.index), d.defaultOn ? 1 : 0) >= 0.5,
    type: d.type,
    freqHz: FREQ.fromNorm(v(bandParamId.freq(d.index), FREQ.toNorm(d.defaultHz))),
    gainDb: GAIN.fromNorm(v(bandParamId.gain(d.index), 0.5)),
    q: Q.fromNorm(v(bandParamId.q(d.index), Q.toNorm(d.defaultQ))),
    slopeDbPerOct:
      SLOPE_VALUES_DB[
        choiceIndex(v(bandParamId.slope(d.index), choiceNorm(2, 6)), SLOPE_VALUES_DB.length)
      ],
  }));
}

/** Plugin-side changes for the Reset All command. */
export function resetChanges(): { id: string; value: number }[] {
  return BANDS.flatMap((d) => [
    { id: bandParamId.on(d.index), value: d.defaultOn ? 1 : 0 },
    { id: bandParamId.freq(d.index), value: FREQ.toNorm(d.defaultHz) },
    { id: bandParamId.gain(d.index), value: GAIN.toNorm(0) },
    { id: bandParamId.q(d.index), value: Q.toNorm(d.defaultQ) },
    {
      id: bandParamId.slope(d.index),
      value: choiceNorm(d.defaultSlopeIdx, SLOPE_VALUES_DB.length),
    },
  ]);
}

export const zeroEqDemo: DemoInstance = {
  info: DEMO_INFO,
  createSnapshot: createDemoSnapshot,
  formatDisplayText,
  tick: ({ tSec, params }) => {
    const paramChanges = sim.resetPending ? resetChanges() : undefined;
    sim.resetPending = false;

    // Pre: pink-ish slope with drifting partials, smoothed like the plugin's analyser.
    const pre = new Float32Array(SPECTRUM_BINS);
    for (let i = 0; i < SPECTRUM_BINS; i++) {
      const hz = BIN_HZ[i];
      const octave = Math.log2(hz / 1000);
      let db = -52 - 3.2 * octave - 0.9 * octave * octave * (hz > 8000 ? 1 : 0);
      db += 4 * Math.sin(tSec * 1.3 + i * 0.21) + 3 * Math.sin(tSec * 0.7 + i * 0.05);
      for (const [f0, amp] of [
        [110, 14],
        [220, 9],
        [440, 7],
        [1320, 5],
      ] as const) {
        const d = Math.log2(hz / (f0 * (1 + 0.01 * Math.sin(tSec))));
        db += amp * Math.exp(-(d * d) / 0.004) * (0.7 + 0.3 * Math.sin(tSec * 2 + f0));
      }
      db += (Math.random() - 0.5) * 6;
      if (hz > 18000) db -= ((hz - 18000) / 6000) * 40;
      const prev = sim.smooth[i];
      sim.smooth[i] = db > prev ? prev + (db - prev) * 0.6 : prev + (db - prev) * 0.15;
      pre[i] = sim.smooth[i];
    }

    // Post: Pre through the current curve and the output gain (bypassed: Pre as it is).
    const bypassed = isDemoBypassed(params);
    const curve = sampleCurveDb(bypassed ? [] : curveStates(params), BIN_HZ, SAMPLE_RATE);
    const outDb = bypassed ? 0 : OUTPUT.fromNorm(params.OUTPUT_GAIN?.value ?? 0.5);
    const spectrum = new Uint8Array(SPECTRUM_BINS * 2);
    for (let i = 0; i < SPECTRUM_BINS; i++) {
      spectrum[i] = spectrumDbToByte(pre[i]);
      spectrum[SPECTRUM_BINS + i] = spectrumDbToByte(pre[i] + curve[i] + outDb);
    }

    const inPeak = -9 + 3 * Math.sin(tSec * 2.1) + 1.5 * Math.sin(tSec * 5.3);
    const outPeak = inPeak + outDb + (bypassed ? 0 : 1);
    const levels = [
      inPeak,
      inPeak - 0.8,
      outPeak,
      outPeak - 0.8,
      inPeak - 8,
      inPeak - 8.5,
      outPeak - 8,
      outPeak - 8.5,
      -16 + 1.5 * Math.sin(tSec * 0.5),
      -16 + outDb + 1.5 * Math.sin(tSec * 0.5),
    ];
    return { levels, spectrum, paramChanges };
  },
  invokeCommand: (request) => {
    if (request.command === 'zeroeq.resetAll') sim.resetPending = true;
    return null;
  },
};
