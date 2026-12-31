// The chain's rules, as the plugin has them (effects/EffectTypes.h, SlotEditor.cpp).

import { describe, expect, it } from 'vitest';
import {
  lowestFreeUnit,
  SLOT_CHOICES,
  selectedAfterMove,
  slotNormFromUnit,
  spectrumIndexOf,
  type Unit,
  unitName,
  unitOf,
  unitParamPrefix,
  unitsFromSlots,
} from '../strip';

const GATE1 = unitOf('gate', 0);
const COMP1 = unitOf('comp', 0);
const EQ1 = unitOf('eq', 0);
const EQ2 = unitOf('eq', 1);
const LIMIT1 = unitOf('limit', 0);

describe('units', () => {
  it('are numbered as the choices of SLOT_n: Empty, Gate 1..5, Comp 1..5, EQ 1..5, Limit 1..5', () => {
    expect(SLOT_CHOICES).toBe(21);
    expect([GATE1, COMP1, EQ1, EQ2, LIMIT1]).toEqual([0, 5, 10, 11, 15]);
    expect([GATE1, EQ2, 19].map(unitName)).toEqual(['Gate 1', 'EQ 2', 'Limit 5']);
    expect(unitParamPrefix(EQ2)).toBe('EQ2_');
    const all: Unit[] = [null, ...Array.from({ length: 20 }, (_, i) => i)];
    for (const unit of all) expect(unitsFromSlots([slotNormFromUnit(unit)])).toEqual([unit]);
  });

  it('count once when two slots name the same one', () => {
    const norms = [EQ1, null, EQ1, LIMIT1, null].map(slotNormFromUnit);
    expect(unitsFromSlots(norms)).toEqual([EQ1, null, null, LIMIT1, null]);
  });

  it('for a new effect are the lowest free ones', () => {
    expect(lowestFreeUnit([GATE1, COMP1, EQ1, LIMIT1, null], 'eq')).toBe(EQ2);
    expect(lowestFreeUnit([GATE1, COMP1, EQ2, LIMIT1, null], 'eq')).toBe(EQ1);
  });
});

describe('spectrumIndexOf', () => {
  it('counts the EQs before the slot', () => {
    const units = [EQ2, GATE1, EQ1, null, LIMIT1];
    expect([0, 1, 2].map((slot) => spectrumIndexOf(units, slot))).toEqual([0, 1, 1]);
  });
});

describe('selectedAfterMove', () => {
  it('stays on the same effect', () => {
    expect(selectedAfterMove(0, 0, 2)).toBe(2); // the moved one
    expect(selectedAfterMove(1, 0, 2)).toBe(0); // one it passed
    expect(selectedAfterMove(3, 0, 2)).toBe(3); // one beyond
    expect(selectedAfterMove(1, 4, 0)).toBe(2);
  });
});
