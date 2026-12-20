// Synth-80 FX: the value conversions must match Synth-80's synth80-effects.ts, and the type change
// and slot reorder must write what its EffectsRack writes.

import { describe, expect, it } from 'vitest';
import { validate } from '../../../protocol/__tests__/protocolFixtures';
import {
  type InstanceSnapshotMessage,
  PROTOCOL_VERSION,
  type Synth80FxKnob,
} from '../../../protocol/types';
import { createDemoSnapshot, DEMO_TYPES } from '../demo';
import { compactNameFont, isCompactChain, slotsPerRow } from '../EffectChain';
import {
  formatKnob,
  knobNormFromValue,
  knobValueFromNorm,
  parseKnob,
  readFxMeta,
  reorderWrites,
  SLOT_COUNT,
  shiftSelected,
  slotParamId,
  snapKnob,
  typeChangeWrites,
  typeIdFromNorm,
  typeNormFromId,
  visibleKnobs,
} from '../meta';

const knob = (k: Partial<Synth80FxKnob>): Synth80FxKnob => ({ paramOffset: 0, label: 'X', ...k });

describe('knob values (as synth80-effects.ts)', () => {
  it('maps the curves', () => {
    expect(knobValueFromNorm(knob({ min: 0, max: 100 }), 0.25)).toBeCloseTo(25);
    expect(knobValueFromNorm(knob({ min: 1, max: 2000, curve: 'log' }), 0.5)).toBeCloseTo(
      Math.sqrt(2000),
    );
    expect(knobValueFromNorm(knob({ min: 0, max: 10, curve: 'cube' }), 0.5)).toBeCloseTo(1.25);
    expect(knobValueFromNorm(knob({ min: 0, max: 10, curve: 'square' }), 0.5)).toBeCloseTo(2.5);
  });

  it('maps a bipolar knob piecewise around its centre', () => {
    const k = knob({ min: -24, max: 12, bipolarCenter: 0 });
    expect(knobValueFromNorm(k, 0)).toBe(-24);
    expect(knobValueFromNorm(k, 0.5)).toBe(0);
    expect(knobValueFromNorm(k, 0.75)).toBeCloseTo(6);
    expect(knobNormFromValue(k, -12)).toBeCloseTo(0.25);
  });

  it('round-trips every curve', () => {
    for (const curve of ['linear', 'log', 'cube', 'square'] as const) {
      const k = knob({ min: 1, max: 1000, curve });
      for (const v of [0, 0.2, 0.5, 0.9, 1])
        expect(knobNormFromValue(k, knobValueFromNorm(k, v))).toBeCloseTo(v, 9);
    }
  });

  it('formats, parses and snaps enum knobs', () => {
    const k = knob({ enumOptions: ['Room', 'Hall', 'Plate'] });
    expect(formatKnob(k, 0.5)).toBe('Hall');
    expect(parseKnob(k, 'plate')).toBe(1);
    expect(parseKnob(k, 'nope')).toBeNull();
    // Numbers as the readout writes them, with or without the unit ("k" = x1000, "," = ".").
    const rate = knob({ min: 0, max: 10, unit: 'Hz', precision: 2 });
    expect(parseKnob(rate, '2.5')).toBe(0.25);
    expect(parseKnob(rate, '2.5 Hz')).toBe(0.25);
    expect(parseKnob(rate, '2,5')).toBe(0.25);
    expect(parseKnob(rate, '0.005k')).toBe(0.5);
    expect(parseKnob(rate, '1/2')).toBeNull();
    expect(snapKnob(k, 0.4)).toBe(0.5);
    expect(formatKnob(knob({ min: 0, max: 100, unit: '%', precision: 0 }), 0.5)).toBe('50 %');
    expect(formatKnob(knob({ min: 0, max: 1 }), 0.25)).toBe('0.25');
  });

  it('shows a conditional knob only when its condition holds', () => {
    const delay = DEMO_TYPES.find((t) => t.name === 'Delay');
    const sync = visibleKnobs(delay, () => 0).map((k) => `${k.paramOffset}:${k.label}`);
    const free = visibleKnobs(delay, (o) => (o === 0 ? 1 : 0)).map(
      (k) => `${k.paramOffset}:${k.label}`,
    );
    expect(sync).toContain('1:Time');
    expect(sync).not.toContain('2:Time');
    expect(free).toContain('2:Time');
    expect(free).not.toContain('1:Time');
  });
});

describe('writes (as EffectsRack.tsx)', () => {
  it('maps the type enum like effectTypeValueFromIdx', () => {
    expect(typeNormFromId(4, 16)).toBeCloseTo(4 / 15);
    expect(typeIdFromNorm(4 / 15, 16)).toBe(4);
  });

  it('a type change writes the type, then only the defined defaults', () => {
    const eq = DEMO_TYPES.find((t) => t.name === 'EQ');
    if (!eq) throw new Error('EQ');
    const writes = typeChangeWrites(2, eq, 5);
    expect(writes[0]).toEqual({ id: 'SLOT3_TYPE', value: eq.id / 4 });
    expect(writes.slice(1).map((w) => w.id)).toEqual(
      eq.knobs.map((k) => slotParamId.param(2, k.paramOffset)),
    );
  });

  it('a reorder rewrites only the slots that moved, in the new order', () => {
    const values = new Map<string, number>();
    for (let s = 0; s < SLOT_COUNT; s++) {
      values.set(slotParamId.type(s), s / 10);
      for (let p = 0; p < 8; p++) values.set(slotParamId.param(s, p), s + p / 10);
      values.set(slotParamId.bypass(s), s === 0 ? 1 : 0);
    }
    const writes = reorderWrites(0, 3, (id) => values.get(id) ?? 0);
    const after = new Map(values);
    for (const w of writes) after.set(w.id, w.value);
    // 0 1 2 3 4 → 1 2 3 0 4
    expect([0, 1, 2, 3, 4].map((s) => after.get(slotParamId.type(s)))).toEqual([
      0.1, 0.2, 0.3, 0, 0.4,
    ]);
    expect(after.get(slotParamId.bypass(3))).toBe(1);
    expect(after.get(slotParamId.param(3, 7))).toBeCloseTo(0.7);
    expect(writes.some((w) => w.id.startsWith('SLOT5_'))).toBe(false); // slot 5 did not move
    expect(writes).toHaveLength(4 * 10);
    expect(reorderWrites(2, 2, () => 0)).toEqual([]);
  });

  it('keeps the selection on the same effect', () => {
    expect(shiftSelected(0, 0, 3)).toBe(3);
    expect(shiftSelected(2, 0, 3)).toBe(1);
    expect(shiftSelected(4, 0, 3)).toBe(4);
    expect(shiftSelected(1, 3, 0)).toBe(2);
  });
});

describe('layout and data', () => {
  it('folds the chain when five pedals do not fit', () => {
    expect(slotsPerRow(800)).toBe(5);
    expect(slotsPerRow(366)).toBe(3);
    expect(slotsPerRow(200)).toBe(2);
  });

  it('uses the compact tabs only where three do not fit at their usual width', () => {
    // A phone in portrait (the chain about 324 px wide): three a row need the compact form.
    expect(isCompactChain(324, 3)).toBe(true);
    // A phone in landscape or a tablet: three a row fit as they are.
    expect(isCompactChain(650, 3)).toBe(false);
    expect(isCompactChain(1000, 5)).toBe(false);
  });

  it('sizes the compact name so the longest word fits on one line', () => {
    // 95 px tabs (390 px phone): the name shrinks a little; wider tabs keep the largest size,
    // very narrow ones stop at the smallest.
    expect(compactNameFont(95)).toBeCloseTo(55 / 5.8, 5);
    expect(compactNameFont(200)).toBe(10.5);
    expect(compactNameFont(60)).toBe(8.5);
  });

  it('reads fxMeta defensively', () => {
    expect(readFxMeta(undefined)).toEqual([]);
    expect(readFxMeta({ fxMeta: { types: 'x' } } as never)).toEqual([]);
    expect(readFxMeta({ fxMeta: { types: DEMO_TYPES } } as never)).toHaveLength(DEMO_TYPES.length);
  });

  it('the demo snapshot is a valid instance.snapshot with a valid Synth80FxState', () => {
    const snap = createDemoSnapshot();
    const msg: InstanceSnapshotMessage = {
      v: PROTOCOL_VERSION,
      type: 'instance.snapshot',
      payload: snap,
    };
    expect(validate('HubToClientMessage', msg).errors).toBe('');
    expect(validate('Synth80FxState', snap.state).errors).toBe('');
    expect(snap.params).toHaveLength(3 + SLOT_COUNT * 10);
  });
});

describe('notchedPanelPath', () => {
  it('cuts the bottom-right corner with rounded edges', async () => {
    const { notchedPanelPath } = await import('../Synth80FxView');
    const d = notchedPanelPath(300, 500, 128, 200, 4);
    expect(d.startsWith('M 4 0 H 296 A 4 4 0 0 1 300 4')).toBe(true);
    // Down the right edge to the notch, along its top, down its left edge, then the bottom.
    expect(d).toContain('V 296 A 4 4 0 0 1 296 300');
    expect(d).toContain('H 176 A 4 4 0 0 0 172 304');
    expect(d).toContain('V 496 A 4 4 0 0 1 168 500');
    expect(d.endsWith('Z')).toBe(true);
  });
});

describe('knobColumns', () => {
  it('lays eight knobs in whole rows whatever the effect', async () => {
    const { knobColumns } = await import('../SlotEditor');
    expect(knobColumns(529)).toBe(8); // phone landscape: one row, like the plugin
    expect(knobColumns(348)).toBe(4); // phone portrait: two rows of four
    expect(knobColumns(300)).toBe(2);
  });
});
