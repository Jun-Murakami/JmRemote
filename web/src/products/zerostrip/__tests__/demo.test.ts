// The simulated ZeroStrip sends what the plugin would: the fields of remote/ZeroStripRemote.cpp,
// one spectrum per EQ, and the parameter changes of its commands.

import { beforeEach, describe, expect, it } from 'vitest';
import type { CommandRequest, ParamDescriptor } from '../../../protocol/types';
import { createDemoSnapshot, ZEROSTRIP_LEVEL_FIELDS, zeroStripDemo } from '../demo';
import { slotParamId, type Unit, unitOf, unitsFromSlots } from '../strip';

let params: Record<string, ParamDescriptor>;
let tSec = 0;

const tick = () => {
  tSec += 1 / 30;
  const out = zeroStripDemo.tick?.({ tSec, params, isGesturing: () => false });
  for (const { id, value } of out?.paramChanges ?? []) {
    expect(params[id], id).toBeDefined();
    params[id] = { ...params[id], value };
  }
  return out;
};
const invoke = (request: CommandRequest) => zeroStripDemo.invokeCommand?.(request, {});
const units = (): Unit[] =>
  unitsFromSlots([0, 1, 2, 3, 4].map((slot) => params[slotParamId(slot)].value));
const set = (id: string, value: number) => {
  params[id] = { ...params[id], value };
};

const [GATE1, COMP1, EQ1, EQ2, LIMIT1] = [
  unitOf('gate', 0),
  unitOf('comp', 0),
  unitOf('eq', 0),
  unitOf('eq', 1),
  unitOf('limit', 0),
];

beforeEach(() => {
  tSec = 0;
  params = Object.fromEntries(
    (createDemoSnapshot().params as ParamDescriptor[]).map((p) => [p.id, p]),
  );
});

describe('ZeroStrip demo', () => {
  it('starts with Gate, Comp, EQ, Limit and an empty slot', () => {
    expect(units()).toEqual([GATE1, COMP1, EQ1, LIMIT1, null]);
  });

  it('sends a level for every field, and one spectrum per EQ', () => {
    const one = tick();
    expect(one?.levels).toHaveLength(ZEROSTRIP_LEVEL_FIELDS.length);
    expect(one?.levels?.every(Number.isFinite)).toBe(true);
    expect(one?.levels?.[ZEROSTRIP_LEVEL_FIELDS.indexOf('s5.unit')]).toBe(-1);
    expect(one?.spectrum).toHaveLength(512);
    invoke({ command: 'zerostrip.insertEffect', args: { slot: 4, effect: 'eq' } });
    tick();
    expect(tick()?.spectrum).toHaveLength(1024);
  });

  it('inserts the lowest free unit, with its default settings', () => {
    set('EQ2_BAND5_GAIN', 0.9);
    invoke({ command: 'zerostrip.insertEffect', args: { slot: 4, effect: 'eq' } });
    tick();
    expect(units()).toEqual([GATE1, COMP1, EQ1, LIMIT1, EQ2]);
    expect(params.EQ2_BAND5_GAIN.value).toBe(params.EQ2_BAND5_GAIN.defaultNorm);
  });

  it('moves an effect with its settings, and empties a slot', () => {
    set('GATE1_RATIO', 0.7);
    invoke({ command: 'zerostrip.moveSlot', args: { from: 0, to: 2 } });
    invoke({ command: 'zerostrip.insertEffect', args: { slot: 3, effect: 'empty' } });
    tick();
    expect(units()).toEqual([COMP1, EQ1, GATE1, null, null]);
    expect(params.GATE1_RATIO.value).toBe(0.7);
  });

  it('resets the bands of the EQ in the slot, and of nothing else', () => {
    set('EQ1_BAND5_GAIN', 0.9);
    set('GATE1_RATIO', 0.7);
    invoke({ command: 'zerostrip.resetEq', args: { slot: 0 } }); // a gate: nothing happens
    tick();
    expect(params.EQ1_BAND5_GAIN.value).toBe(0.9);
    invoke({ command: 'zerostrip.resetEq', args: { slot: 2 } });
    tick();
    expect(params.EQ1_BAND5_GAIN.value).toBe(0.5);
    expect(params.GATE1_RATIO.value).toBe(0.7);
  });

  it('shows the values as the plugin of that effect would', () => {
    const { formatDisplayText } = zeroStripDemo;
    expect(formatDisplayText('GATE1_RATIO', params.GATE1_RATIO.value)).toBe('4.0');
    expect(formatDisplayText('OUTPUT_GAIN', 0.5)).toBe('0.0');
    expect(formatDisplayText('VU_REFERENCE', 0.25)).toBe('-18');
    expect(formatDisplayText('SLOT_1', 0)).toBe('Empty');
    for (const p of Object.values(params)) expect(p.displayText, p.id).not.toBe('');
  });
});
