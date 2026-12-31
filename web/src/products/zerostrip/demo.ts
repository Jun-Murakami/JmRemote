// ZeroStrip in Demo Mode: the demos of the four plugins in one chain, with the slots, the output
// gain and the VU levels of ZeroStrip (PluginProcessor::createParameterLayout,
// remote/ZeroStripRemote.cpp). Each effect plays its own demo signal: the output of one slot is
// not the input of the next.

import { arrayMove } from '@dnd-kit/sortable';
import {
  type DemoInstance,
  type DemoTickInput,
  type DemoTickOutput,
  demoBypassParam,
  isDemoBypassed,
} from '../../core';
import type { InstanceSnapshot, ParamDescriptor, PublicInstanceInfo } from '../../protocol/types';
import { demoLevels as demoVuLevels } from '../tinyvu/demo';
import { zeroCompDemo } from '../zerocomp/demo';
import { resetChanges, SPECTRUM_BINS, zeroEqDemo } from '../zeroeq/demo';
import { zeroGateDemo } from '../zerogate/demo';
import { zeroLimitDemo } from '../zerolimit/demo';
import {
  EFFECTS,
  type EffectId,
  lowestFreeUnit,
  SLOT_CHOICES,
  SLOT_COUNT,
  slotLevelPrefix,
  slotNormFromUnit,
  slotParamId,
  type Unit,
  unitEffect,
  unitName,
  unitOf,
  unitParamPrefix,
  unitsFromSlots,
} from './strip';

export const DEMO_INSTANCE_ID = 'demo-zerostrip-1';
export const DEMO_SHORT_ID = 12;

export const DEMO_INFO: PublicInstanceInfo = {
  instanceId: DEMO_INSTANCE_ID,
  instanceShortId: DEMO_SHORT_ID,
  pluginType: 'zerostrip',
  pluginName: 'ZeroStrip',
  trackName: 'Lead Vocal',
  trackColor: '#f76b15',
  bypassed: false,
  nickname: '',
  format: 'Demo',
  schemaHash: 'demo-zerostrip-v1',
};

const DEMOS: Record<EffectId, DemoInstance> = {
  gate: zeroGateDemo,
  comp: zeroCompDemo,
  eq: zeroEqDemo,
  limit: zeroLimitDemo,
};
const effectDemo = (unit: number) => DEMOS[unitEffect(unit).id];
const UNITS = Array.from({ length: SLOT_CHOICES - 1 }, (_, unit) => unit);

const WAVEFORM_SLICES = Array.from({ length: 12 }, (_, i) => i);
/** What the plugin sends for each slot, after "s1." .. "s5.". */
const SLOT_FIELDS: readonly string[] = [
  'unit',
  ...['inPeakL', 'inPeakR', 'outPeakL', 'outPeakR', 'inRmsL', 'inRmsR', 'outRmsL', 'outRmsR'],
  ...['inMomentary', 'outMomentary', 'grDb', 'detectorDb', 'wfCount'],
  ...WAVEFORM_SLICES.map((i) => `wfPeak${i}`),
  ...WAVEFORM_SLICES.map((i) => `wfGr${i}`),
];
export const ZEROSTRIP_LEVEL_FIELDS: readonly string[] = [
  'vuL',
  'vuR',
  'vuChannels',
  ...Array.from({ length: SLOT_COUNT }, (_, slot) =>
    SLOT_FIELDS.map((field) => slotLevelPrefix(slot) + field),
  ).flat(),
];

const DEFAULT_CHAIN: readonly Unit[] = [
  unitOf('gate', 0),
  unitOf('comp', 0),
  unitOf('eq', 0),
  unitOf('limit', 0),
  null,
];

type Command = { units: (now: readonly Unit[]) => Unit[] } | { resetEq: number };
/** What the phone asked for since the last tick (a tick knows the parameters, a command not). */
let queue: Command[] = [];

const OUTPUT_DB = 24;
const outputDb = (norm: number) => (norm - 0.5) * 2 * OUTPUT_DB;
const referenceDb = (norm: number) => Math.round(norm * 24 - 24);

/** The first unit of each kind starts as in its own demo, the others with the default settings. */
function unitParams(unit: number): ParamDescriptor[] {
  const demo = effectDemo(unit);
  const first = unit === unitOf(unitEffect(unit).id, 0);
  // ZeroEQ's demo calls its curve the default; a new EQ is flat.
  const flat = new Map(demo === zeroEqDemo ? resetChanges().map((c) => [c.id, c.value]) : []);
  // The demos send full snapshots: every entry is a ParamDescriptor.
  const params = demo.createSnapshot().params as readonly ParamDescriptor[];
  return params.map((p) => {
    const defaultNorm = flat.get(p.id) ?? p.defaultNorm;
    const value = first ? p.value : defaultNorm;
    return {
      ...p,
      id: unitParamPrefix(unit) + p.id,
      name: `${unitName(unit)} ${p.name}`,
      defaultNorm,
      value,
      displayText: demo.formatDisplayText(p.id, value),
    };
  });
}

export function createDemoSnapshot(): InstanceSnapshot {
  queue = [];
  const slotLabels = ['Empty', ...UNITS.map(unitName)];
  return {
    instanceId: DEMO_INSTANCE_ID,
    instanceShortId: DEMO_SHORT_ID,
    schemaHash: 'demo-zerostrip-v1',
    compact: false,
    meterLayout: { levelFields: [...ZEROSTRIP_LEVEL_FIELDS], spectrumBins: SPECTRUM_BINS },
    params: [
      demoBypassParam(),
      {
        id: 'OUTPUT_GAIN',
        name: 'Output Gain',
        kind: 'float',
        minReal: -OUTPUT_DB,
        maxReal: OUTPUT_DB,
        defaultNorm: 0.5,
        value: 0.5,
        unit: 'dB',
        displayText: '0.0',
      },
      {
        id: 'VU_REFERENCE',
        name: 'VU Reference',
        kind: 'float',
        minReal: -24,
        maxReal: 0,
        defaultNorm: 0.25,
        value: 0.25,
        unit: 'dBFS',
        displayText: '-18',
      },
      ...DEFAULT_CHAIN.map(
        (unit, slot): ParamDescriptor => ({
          id: slotParamId(slot),
          name: `Slot ${slot + 1}`,
          kind: 'enum',
          defaultNorm: slotNormFromUnit(unit),
          value: slotNormFromUnit(unit),
          labels: slotLabels,
          displayText: unit === null ? 'Empty' : unitName(unit),
        }),
      ),
      ...UNITS.flatMap(unitParams),
    ],
    state: {},
  };
}

export function formatDemoDisplayText(paramId: string, norm: number): string {
  if (paramId === 'OUTPUT_GAIN') return outputDb(norm).toFixed(1);
  if (paramId === 'VU_REFERENCE') return String(referenceDb(norm));
  if (paramId.startsWith('SLOT_')) {
    const [unit] = unitsFromSlots([norm]);
    return unit === null ? 'Empty' : unitName(unit);
  }
  const unit = UNITS.find((u) => paramId.startsWith(unitParamPrefix(u)));
  if (unit === undefined) return norm >= 0.5 ? 'On' : 'Off';
  return effectDemo(unit).formatDisplayText(paramId.slice(unitParamPrefix(unit).length), norm);
}

type Params = DemoTickInput['params'];
type Change = { id: string; value: number };

/** A unit's parameters under the IDs of the plugin it comes from; bypassed with the whole strip. */
function paramsOfUnit(params: Params, unit: number): Params {
  const prefix = unitParamPrefix(unit);
  const own: Record<string, ParamDescriptor> = {};
  for (const [id, param] of Object.entries(params))
    if (id.startsWith(prefix)) own[id.slice(prefix.length)] = param;
  if (isDemoBypassed(params) && own.BYPASS) own.BYPASS = { ...own.BYPASS, value: 1 };
  return own;
}

const readUnits = (params: Params) =>
  unitsFromSlots(
    Array.from({ length: SLOT_COUNT }, (_, slot) => params[slotParamId(slot)]?.value ?? 0),
  );

/** Runs the queued commands: the parameter changes the plugin would report. */
function runCommands(params: Params): Change[] {
  const changes: Change[] = [];
  const before = readUnits(params);
  let units = before;
  for (const command of queue) {
    if ('units' in command) {
      units = command.units(units);
      continue;
    }
    const unit = units[command.resetEq];
    if (unit !== null && unitEffect(unit).id === 'eq')
      for (const { id, value } of resetChanges())
        changes.push({ id: unitParamPrefix(unit) + id, value });
  }
  queue = [];
  units.forEach((unit, slot) => {
    if (unit === before[slot]) return;
    changes.push({ id: slotParamId(slot), value: slotNormFromUnit(unit) });
    // A unit that was in no slot comes with its default settings.
    if (unit === null || before.includes(unit)) return;
    const prefix = unitParamPrefix(unit);
    for (const p of Object.values(params))
      if (p.id.startsWith(prefix)) changes.push({ id: p.id, value: p.defaultNorm });
  });
  return changes;
}

function tick(input: DemoTickInput): DemoTickOutput {
  const { tSec, params } = input;
  const [vuL, vuR] = demoVuLevels(tSec);
  const gain = isDemoBypassed(params) ? 0 : outputDb(params.OUTPUT_GAIN?.value ?? 0.5);
  const levels = [vuL + gain, vuR + gain, 2];
  const spectra: Uint8Array[] = [];
  // Two of a kind share their demo's state: the second one shows the levels of the first.
  const done = new Map<EffectId, Map<string, number>>();
  for (const unit of readUnits(params)) {
    if (unit === null) {
      levels.push(...SLOT_FIELDS.map((field) => (field === 'unit' ? -1 : 0)));
      continue;
    }
    const { id } = unitEffect(unit);
    let byName = done.get(id);
    if (!byName || id === 'eq') {
      const out = DEMOS[id].tick?.({ ...input, params: paramsOfUnit(params, unit) });
      if (out?.spectrum) spectra.push(out.spectrum);
      byName = new Map(FIELDS_OF[id].map((field, i) => [field, out?.levels?.[i] ?? 0]));
      done.set(id, byName);
    }
    for (const field of SLOT_FIELDS)
      levels.push(field === 'unit' ? unit : (byName.get(field) ?? 0));
  }
  const spectrum = new Uint8Array(spectra.reduce((n, s) => n + s.length, 0));
  spectra.reduce((at, s) => {
    spectrum.set(s, at);
    return at + s.length;
  }, 0);
  return {
    levels,
    spectrum: spectra.length > 0 ? spectrum : undefined,
    paramChanges: runCommands(params),
  };
}

/** The level fields of each effect's own demo. */
const FIELDS_OF = Object.fromEntries(
  EFFECTS.map(({ id }) => [id, DEMOS[id].createSnapshot().meterLayout.levelFields]),
) as unknown as Record<EffectId, readonly string[]>;

export const zeroStripDemo: DemoInstance = {
  info: DEMO_INFO,
  createSnapshot: createDemoSnapshot,
  formatDisplayText: formatDemoDisplayText,
  tick,
  invokeCommand: (request) => {
    if (request.command === 'zerostrip.insertEffect') {
      const { slot, effect } = request.args;
      queue.push({
        units: (now) =>
          now.map((unit, i) =>
            i !== slot ? unit : effect === 'empty' ? null : lowestFreeUnit(now, effect),
          ),
      });
    } else if (request.command === 'zerostrip.moveSlot') {
      const { from, to } = request.args;
      queue.push({ units: (now) => arrayMove([...now], from, to) });
    } else if (request.command === 'zerostrip.resetEq') {
      queue.push({ resetEq: request.args.slot });
    }
    return null;
  },
};
