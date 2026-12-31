// ZeroStrip's chain as the plugin describes it (effects/EffectTypes.h): five slots, each empty or
// holding one unit. A unit is one of the five Gates, Comps, EQs or Limits; its parameters belong
// to it and not to the slot ('GATE1_THRESHOLD'), so they stay with it when the chain is reordered.

import { arrayMove } from '@dnd-kit/sortable';
import { enumIndex } from '../../core';

export const SLOT_COUNT = 5;
const UNITS_PER_EFFECT = 5;

/** In the order of the plugin's EffectType. `id` is what `zerostrip.insertEffect` takes. */
export const EFFECTS = [
  { id: 'gate', name: 'Gate', prefix: 'GATE' },
  { id: 'comp', name: 'Comp', prefix: 'COMP' },
  { id: 'eq', name: 'EQ', prefix: 'EQ' },
  { id: 'limit', name: 'Limit', prefix: 'LIMIT' },
] as const;

export type Effect = (typeof EFFECTS)[number];
export type EffectId = Effect['id'];

/** A unit's number (Gate 1..5, Comp 1..5, EQ 1..5, Limit 1..5 from 0), or null for an empty slot. */
export type Unit = number | null;

/** SLOT_n has Empty and then every unit. */
export const SLOT_CHOICES = 1 + EFFECTS.length * UNITS_PER_EFFECT;

export const slotParamId = (slot: number) => `SLOT_${slot + 1}`;
export const slotNormFromUnit = (unit: Unit) => (unit === null ? 0 : unit + 1) / (SLOT_CHOICES - 1);

export const unitOf = (effect: EffectId, instance: number) =>
  EFFECTS.findIndex((e) => e.id === effect) * UNITS_PER_EFFECT + instance;
export const unitEffect = (unit: number): Effect => EFFECTS[Math.floor(unit / UNITS_PER_EFFECT)];
const unitNumber = (unit: number) => (unit % UNITS_PER_EFFECT) + 1;
/** 'Gate 1': the name in the host's automation list. */
export const unitName = (unit: number) => `${unitEffect(unit).name} ${unitNumber(unit)}`;
/** 'GATE1_': before every parameter ID of the unit. */
export const unitParamPrefix = (unit: number) => `${unitEffect(unit).prefix}${unitNumber(unit)}_`;
/** 's1.': before every level field of what is in the slot. */
export const slotLevelPrefix = (slot: number) => `s${slot + 1}.`;

/**
 * The units in the slots from the SLOT_n values (0..1). A unit named by two slots counts in the
 * first of them only, as in the plugin (automation can bring that about).
 */
export function unitsFromSlots(norms: readonly number[]): Unit[] {
  const units: Unit[] = [];
  for (const norm of norms) {
    const index = enumIndex(norm, SLOT_CHOICES);
    const unit = index === 0 ? null : index - 1;
    units.push(unit !== null && units.includes(unit) ? null : unit);
  }
  return units;
}

/** Which of the spectra the plugin sends (one per EQ, in slot order) belongs to the slot. */
export function spectrumIndexOf(units: readonly Unit[], slot: number): number {
  return units.slice(0, slot).filter((u) => u !== null && unitEffect(u).id === 'eq').length;
}

/** Where the selected slot's effect is after the one in `from` was moved to `to`. */
export function selectedAfterMove(selected: number, from: number, to: number): number {
  const order = arrayMove(
    Array.from({ length: SLOT_COUNT }, (_, i) => i),
    from,
    to,
  );
  return order.indexOf(selected);
}

/** The unit the plugin takes for a new effect: the lowest one of its kind not in any slot. */
export function lowestFreeUnit(units: readonly Unit[], effect: EffectId): Unit {
  for (let i = 0; i < UNITS_PER_EFFECT; i++)
    if (!units.includes(unitOf(effect, i))) return unitOf(effect, i);
  return null;
}
