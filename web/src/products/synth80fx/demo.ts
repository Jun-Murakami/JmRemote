// Synth-80 FX in Demo Mode. The real effect definitions come from the plugin (generated from
// Synth-80's own sources) and are not kept in JmRemote, so the demo carries a small set of its
// own, enough to show the chain, the knob grid, the conditional knobs (Delay's Time) and a
// bipolar knob (EQ gain).

import type { DemoInstance } from '../../core';
import type {
  InstanceSnapshot,
  ParamDescriptor,
  PublicInstanceInfo,
  Synth80FxEffectType,
  Synth80FxState,
} from '../../protocol/types';
import { PARAMS_PER_SLOT, SLOT_COUNT, slotParamId } from './meta';

export const DEMO_INSTANCE_ID = 'demo-synth80fx-1';
export const DEMO_SHORT_ID = 8;

export const DEMO_INFO: PublicInstanceInfo = {
  instanceId: DEMO_INSTANCE_ID,
  instanceShortId: DEMO_SHORT_ID,
  pluginType: 'synth80fx',
  pluginName: 'Synth-80 FX',
  trackName: 'Synth Bus',
  trackColor: '#8e4ec6',
  nickname: '',
  format: 'Demo',
  schemaHash: 'demo-synth80fx-v1',
};

/** Demo-only effect set (ids = positions of DEMO_TYPE_LABELS). */
export const DEMO_TYPES: Synth80FxEffectType[] = [
  { id: 0, name: 'Off', knobs: [] },
  {
    id: 1,
    name: 'Digital Chorus',
    knobs: [
      {
        paramOffset: 0,
        label: 'Rate',
        unit: 'Hz',
        min: 0.1,
        max: 10,
        curve: 'log',
        defaultValue: 0.4,
      },
      {
        paramOffset: 1,
        label: 'Depth',
        unit: '%',
        min: 0,
        max: 100,
        precision: 0,
        defaultValue: 0.5,
      },
      {
        paramOffset: 2,
        label: 'Mix',
        unit: '%',
        min: 0,
        max: 100,
        precision: 0,
        defaultValue: 0.5,
      },
    ],
  },
  {
    id: 2,
    name: 'Delay',
    knobs: [
      { paramOffset: 0, label: 'Mode', enumOptions: ['Sync', 'Free'], defaultValue: 0 },
      {
        paramOffset: 1,
        label: 'Time',
        enumOptions: ['1/16', '1/8.', '1/8', '1/4.', '1/4'],
        visibleWhen: { paramOffset: 0, enumIdx: 0 },
        defaultValue: 0.5,
      },
      {
        paramOffset: 2,
        label: 'Time',
        unit: 'ms',
        min: 1,
        max: 2000,
        curve: 'log',
        precision: 0,
        visibleWhen: { paramOffset: 0, enumIdx: 1 },
        defaultValue: 0.77,
      },
      {
        paramOffset: 3,
        label: 'Feed-\nback',
        unit: '%',
        min: 0,
        max: 100,
        precision: 0,
        defaultValue: 0.35,
      },
      {
        paramOffset: 4,
        label: 'Mix',
        unit: '%',
        min: 0,
        max: 100,
        precision: 0,
        defaultValue: 0.3,
      },
    ],
  },
  {
    id: 3,
    name: 'EQ',
    knobs: [
      {
        paramOffset: 0,
        label: 'Low\nGain',
        unit: 'dB',
        min: -18,
        max: 12,
        bipolarCenter: 0,
        precision: 1,
        defaultValue: 0.5,
      },
      {
        paramOffset: 1,
        label: 'Low\nFreq',
        unit: 'Hz',
        min: 40,
        max: 800,
        curve: 'log',
        precision: 0,
        defaultValue: 0.45,
      },
      {
        paramOffset: 2,
        label: 'Mid\nGain',
        unit: 'dB',
        min: -18,
        max: 12,
        bipolarCenter: 0,
        precision: 1,
        defaultValue: 0.5,
      },
      {
        paramOffset: 3,
        label: 'Mid\nFreq',
        unit: 'Hz',
        min: 200,
        max: 6000,
        curve: 'log',
        precision: 0,
        defaultValue: 0.5,
      },
      {
        paramOffset: 4,
        label: 'High\nGain',
        unit: 'dB',
        min: -18,
        max: 12,
        bipolarCenter: 0,
        precision: 1,
        defaultValue: 0.5,
      },
      {
        paramOffset: 5,
        label: 'High\nFreq',
        unit: 'Hz',
        min: 1500,
        max: 16000,
        curve: 'log',
        precision: 0,
        defaultValue: 0.6,
      },
    ],
  },
  {
    id: 4,
    name: 'Reverb',
    knobs: [
      { paramOffset: 0, label: 'Mode', enumOptions: ['Room', 'Hall', 'Plate'], defaultValue: 1 },
      {
        paramOffset: 1,
        label: 'Pre-\nDelay',
        unit: 'ms',
        min: 0,
        max: 200,
        curve: 'square',
        precision: 0,
        defaultValue: 0.4,
      },
      {
        paramOffset: 2,
        label: 'Decay',
        unit: 's',
        min: 0.2,
        max: 12,
        curve: 'cube',
        precision: 1,
        defaultValue: 0.55,
      },
      {
        paramOffset: 3,
        label: 'Damping',
        unit: '%',
        min: 0,
        max: 100,
        precision: 0,
        defaultValue: 0.35,
      },
      {
        paramOffset: 4,
        label: 'Width',
        unit: '%',
        min: 0,
        max: 100,
        precision: 0,
        defaultValue: 1,
      },
      {
        paramOffset: 5,
        label: 'Mix',
        unit: '%',
        min: 0,
        max: 100,
        precision: 0,
        defaultValue: 0.25,
      },
    ],
  },
];

const DEMO_TYPE_LABELS = DEMO_TYPES.map((t) => t.name);
/** The demo's starting chain: Digital Chorus → Delay → EQ → Reverb → Off. */
const START_CHAIN = [1, 2, 3, 4, 0];

const float = (
  id: string,
  name: string,
  min: number,
  max: number,
  norm: number,
  unit = '',
): ParamDescriptor => ({
  id,
  name,
  kind: 'float',
  minReal: min,
  maxReal: max,
  defaultNorm: norm,
  value: norm,
  unit,
  displayText: formatDisplayText(id, norm),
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
  defaultNorm: 0,
  value: labels.length > 1 ? index / (labels.length - 1) : 0,
  labels: [...labels],
  displayText: labels[index],
});

export function slotParams(slot: number): ParamDescriptor[] {
  const typeId = START_CHAIN[slot];
  const type = DEMO_TYPES[typeId];
  const values = Array.from({ length: PARAMS_PER_SLOT }, (_, p) => {
    const k = type.knobs.find((x) => x.paramOffset === p);
    return k?.defaultValue ?? 0;
  });
  return [
    choice(slotParamId.type(slot), `FX ${slot + 1} Type`, DEMO_TYPE_LABELS, typeId),
    ...values.map((v, p) => float(slotParamId.param(slot, p), `FX ${slot + 1} P${p}`, 0, 1, v)),
    choice(slotParamId.bypass(slot), `FX ${slot + 1} Bypass`, ['Off', 'On'], 0),
  ];
}

export function createDemoSnapshot(): InstanceSnapshot {
  const state: Synth80FxState = { fxMeta: { types: DEMO_TYPES } };
  return {
    instanceId: DEMO_INSTANCE_ID,
    instanceShortId: DEMO_SHORT_ID,
    schemaHash: 'demo-synth80fx-v1',
    compact: false,
    meterLayout: { levelFields: ['outPeakL', 'outPeakR'], spectrumBins: 0 },
    params: [
      float('MASTER_VOLUME', 'Master', -30, 0, 0.6, 'dB'),
      float('PATCH_VOLUME', 'Patch Volume', -12, 12, 0.5, 'dB'),
      choice('FX_MASTER_BYPASS', 'FX Master Bypass', ['Off', 'On'], 0),
      ...Array.from({ length: SLOT_COUNT }, (_, s) => slotParams(s)).flat(),
    ],
    state: state as unknown as InstanceSnapshot['state'],
  };
}

export function formatDisplayText(paramId: string, norm: number): string {
  if (paramId === 'MASTER_VOLUME') return (-30 + norm * 30).toFixed(1);
  if (paramId === 'PATCH_VOLUME') return (-12 + norm * 24).toFixed(1);
  if (paramId === 'FX_MASTER_BYPASS' || paramId.endsWith('_BYPASS'))
    return norm >= 0.5 ? 'On' : 'Off';
  if (paramId.endsWith('_TYPE')) {
    const n = DEMO_TYPE_LABELS.length;
    return DEMO_TYPE_LABELS[Math.round(norm * (n - 1))] ?? '';
  }
  return norm.toFixed(3);
}

export const synth80FxDemo: DemoInstance = {
  info: DEMO_INFO,
  createSnapshot: createDemoSnapshot,
  formatDisplayText,
  tick: ({ tSec, params }) => {
    const master = -30 + (params.MASTER_VOLUME?.value ?? 0.6) * 30;
    const patch = -12 + (params.PATCH_VOLUME?.value ?? 0.5) * 24;
    const body =
      -14 + 4 * Math.sin(tSec * 1.7) + 2 * Math.sin(tSec * 5.1) + (Math.random() - 0.5) * 2;
    const out = body + master + patch + 12;
    return { levels: [out, out - 0.7] };
  },
};
