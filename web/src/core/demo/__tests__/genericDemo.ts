// A simulated instance of a plugin that has no product view: the tests' stand-in for the generic
// fallback view (ADR-09), with every parameter kind. Not listed in Demo Mode (products/registry.ts).

import type {
  InstanceSnapshot,
  ParamDescriptor,
  PublicInstanceInfo,
} from '../../../protocol/types';
import { enumIndex, isOn } from '../../params';
import type { DemoInstance } from '../types';

const INFO: PublicInstanceInfo = {
  instanceId: 'demo-generic-1',
  instanceShortId: 2,
  pluginType: 'demo-generic',
  pluginName: 'Generic Demo',
  trackName: 'Bus 1',
  trackColor: '#30a46c',
  nickname: '',
  format: 'Demo',
  schemaHash: 'demo-generic-v1',
};

/** Definitions with their default values; display texts are filled in by createSnapshot(). */
const PARAMS: ParamDescriptor[] = [
  {
    id: 'DRIVE',
    name: 'Drive',
    kind: 'float',
    minReal: 0,
    maxReal: 24,
    defaultNorm: 0.25,
    value: 0.25,
    unit: 'dB',
    displayText: '',
  },
  {
    id: 'MODE',
    name: 'Mode',
    kind: 'enum',
    defaultNorm: 0,
    value: 0,
    labels: ['Clean', 'Warm', 'Crunch'],
    displayText: '',
  },
  { id: 'BYPASS', name: 'Bypass', kind: 'bool', defaultNorm: 0, value: 0, displayText: '' },
  {
    id: 'MIX',
    name: 'Mix',
    kind: 'float',
    minReal: 0,
    maxReal: 100,
    defaultNorm: 1,
    value: 1,
    unit: '%',
    displayText: '',
  },
  {
    id: 'OUTPUT',
    name: 'Output',
    kind: 'float',
    minReal: -24,
    maxReal: 24,
    defaultNorm: 0.5,
    value: 0.5,
    unit: 'dB',
    displayText: '',
  },
];

/** What a plugin would report as the display text of `norm` for this descriptor. */
export function formatGenericDisplayText(param: ParamDescriptor, norm: number): string {
  const labels = param.labels ?? [];
  if (param.kind === 'bool') {
    const on = isOn(norm);
    return labels[on ? 1 : 0] ?? (on ? 'On' : 'Off');
  }
  if (param.kind === 'enum' && labels.length > 0) {
    return labels[enumIndex(norm, labels.length)];
  }
  if (param.minReal !== undefined && param.maxReal !== undefined) {
    const real = param.minReal + norm * (param.maxReal - param.minReal);
    return param.unit ? `${real.toFixed(1)} ${param.unit}` : real.toFixed(1);
  }
  return `${Math.round(norm * 100)}%`;
}

export const genericDemoInstance: DemoInstance = {
  info: INFO,
  createSnapshot: (): InstanceSnapshot => ({
    instanceId: INFO.instanceId,
    instanceShortId: INFO.instanceShortId,
    schemaHash: INFO.schemaHash,
    compact: false,
    meterLayout: { levelFields: [], spectrumBins: 0 },
    params: PARAMS.map((p) => ({ ...p, displayText: formatGenericDisplayText(p, p.value) })),
    state: {},
  }),
  formatDisplayText: (paramId, norm) => {
    const param = PARAMS.find((p) => p.id === paramId);
    return param ? formatGenericDisplayText(param, norm) : `${Math.round(norm * 100)}%`;
  },
};
