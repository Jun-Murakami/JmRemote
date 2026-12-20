// Synth-80 FX: the effect definitions the plugin sends (Synth80FxState.fxMeta, generated from
// Synth-80's synth80-effects.ts) and the logic around them. The conversions and the type-change /
// reorder writes are the same as the plugin's own UI (synth80-effects.ts effectValueFromNormalized
// and friends, EffectsRack.tsx handleSelectType / reorderEffectSlots), so the phone and the PC
// window leave the plugin in the same state.

import { parseEntryNumber } from '../../core';
import type {
  JsonObject,
  Synth80FxEffectType,
  Synth80FxKnob,
  Synth80FxState,
} from '../../protocol/types';

export const SLOT_COUNT = 5;
export const PARAMS_PER_SLOT = 8;

export const slotParamId = {
  type: (slot: number) => `SLOT${slot + 1}_TYPE`,
  param: (slot: number, offset: number) => `SLOT${slot + 1}_P${offset}`,
  bypass: (slot: number) => `SLOT${slot + 1}_BYPASS`,
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));

/** The effect definitions out of the snapshot's state; none when missing or malformed. */
export function readFxMeta(state: JsonObject | null | undefined): Synth80FxEffectType[] {
  const meta = (state as Partial<Synth80FxState> | null | undefined)?.fxMeta;
  const types = meta?.types;
  if (!Array.isArray(types)) return [];
  return types.filter(
    (t): t is Synth80FxEffectType =>
      typeof t?.id === 'number' && typeof t?.name === 'string' && Array.isArray(t?.knobs),
  );
}

// ---- the effect type (SLOTn_TYPE is an enum whose position is the effect id) ----

/** Effect id from the type parameter's normalized value (`labelCount` enum steps). */
export function typeIdFromNorm(norm: number, labelCount: number): number {
  const n = Math.max(2, labelCount);
  return Math.min(n - 1, Math.max(0, Math.round(clamp01(norm) * (n - 1))));
}

export function typeNormFromId(id: number, labelCount: number): number {
  const n = Math.max(2, labelCount);
  return Math.min(1, Math.max(0, id / (n - 1)));
}

export function findType(
  types: readonly Synth80FxEffectType[],
  id: number,
): Synth80FxEffectType | undefined {
  return types.find((t) => t.id === id);
}

// ---- one knob: normalized ⇄ shown value ----

export function enumIndex(knob: Synth80FxKnob, v01: number): number {
  const n = knob.enumOptions?.length ?? 0;
  return n > 0 ? Math.min(n - 1, Math.max(0, Math.round(clamp01(v01) * (n - 1)))) : 0;
}

/** 0..1 → the shown value (an option index for an enum knob). */
export function knobValueFromNorm(knob: Synth80FxKnob, v01: number): number {
  if (knob.enumOptions) return enumIndex(knob, v01);
  const min = knob.min ?? 0;
  const max = knob.max ?? 1;
  const v = clamp01(v01);
  if (knob.bipolarCenter !== undefined) {
    const c = knob.bipolarCenter;
    return v < 0.5 ? min + (c - min) * (v * 2) : c + (max - c) * ((v - 0.5) * 2);
  }
  switch (knob.curve) {
    case 'log':
      return min > 0 && max > min ? min * (max / min) ** v : min + (max - min) * v;
    case 'cube':
      return min + (max - min) * v * v * v;
    case 'square':
      return min + (max - min) * v * v;
    default:
      return min + (max - min) * v;
  }
}

/** The shown value → 0..1. */
export function knobNormFromValue(knob: Synth80FxKnob, real: number): number {
  if (knob.enumOptions) {
    const n = knob.enumOptions.length;
    const idx = Math.min(n - 1, Math.max(0, Math.round(real)));
    return n > 1 ? idx / (n - 1) : 0;
  }
  const min = knob.min ?? 0;
  const max = knob.max ?? 1;
  if (max <= min) return 0;
  if (knob.bipolarCenter !== undefined) {
    const c = knob.bipolarCenter;
    if (real <= c) return Math.min(0.5, Math.max(0, ((real - min) / (c - min)) * 0.5));
    return Math.min(1, Math.max(0.5, 0.5 + ((real - c) / (max - c)) * 0.5));
  }
  const t = clamp01((real - min) / (max - min));
  switch (knob.curve) {
    case 'log':
      return min > 0 && real > 0 ? clamp01(Math.log(real / min) / Math.log(max / min)) : t;
    case 'cube':
      return Math.cbrt(t);
    case 'square':
      return Math.sqrt(t);
    default:
      return t;
  }
}

/** "1.50 Hz", "50 %", "Plate" (as formatEffectValue). */
export function formatKnob(knob: Synth80FxKnob, v01: number): string {
  if (knob.enumOptions) return knob.enumOptions[enumIndex(knob, v01)] ?? '';
  const text = knobValueFromNorm(knob, v01).toFixed(knob.precision ?? 2);
  return knob.unit ? `${text} ${knob.unit}` : text;
}

/** The number part of formatKnob (the unit is drawn beside the value box). */
export function formatKnobNumber(knob: Synth80FxKnob, v01: number): string {
  if (knob.enumOptions) return formatKnob(knob, v01);
  return knobValueFromNorm(knob, v01).toFixed(knob.precision ?? 2);
}

/** Typed text → 0..1: an option's name or number for an enum knob, else a value in the unit. */
export function parseKnob(knob: Synth80FxKnob, text: string): number | null {
  const t = text.trim();
  if (knob.enumOptions) {
    const byName = knob.enumOptions.findIndex((o) => o.toLowerCase() === t.toLowerCase());
    if (byName >= 0) return knobNormFromValue(knob, byName);
    return null;
  }
  // A number in the unit, as the readout writes it ("1.5", "1.5 Hz", "1,5", "2k").
  const n = parseEntryNumber(t.replace(/,/g, '.'));
  return n !== null ? knobNormFromValue(knob, n) : null;
}

/** Snaps a dragged position to the knob's steps (enum knobs only). */
export function snapKnob(knob: Synth80FxKnob, v01: number): number {
  const n = knob.enumOptions?.length ?? 0;
  return n > 1 ? enumIndex(knob, v01) / (n - 1) : clamp01(v01);
}

/** The knobs shown for a slot: those without visibleWhen, or whose condition holds. */
export function visibleKnobs(
  type: Synth80FxEffectType | undefined,
  readValue: (offset: number) => number,
): Synth80FxKnob[] {
  if (!type) return [];
  return type.knobs.filter((k) => {
    if (!k.visibleWhen) return true;
    const ref = type.knobs.find((r) => r.paramOffset === k.visibleWhen?.paramOffset);
    if (!ref?.enumOptions) return true;
    return enumIndex(ref, readValue(ref.paramOffset)) === k.visibleWhen.enumIdx;
  });
}

// ---- writes ----

export interface ParamWrite {
  id: string;
  value: number;
}

/** Changing a slot's type: the type, then the new type's defaults (offsets without one stay). */
export function typeChangeWrites(
  slot: number,
  type: Synth80FxEffectType,
  typeLabelCount: number,
): ParamWrite[] {
  const writes: ParamWrite[] = [
    { id: slotParamId.type(slot), value: typeNormFromId(type.id, typeLabelCount) },
  ];
  for (const k of type.knobs) {
    if (k.defaultValue === undefined) continue;
    writes.push({ id: slotParamId.param(slot, k.paramOffset), value: clamp01(k.defaultValue) });
  }
  return writes;
}

/**
 * Moving slot `src` to position `target`: every slot whose position changes gets its type, eight
 * parameters and bypass written in the new order; the others are not touched.
 */
export function reorderWrites(
  src: number,
  target: number,
  readValue: (id: string) => number,
): ParamWrite[] {
  if (src === target) return [];
  const snaps = Array.from({ length: SLOT_COUNT }, (_, slot) => ({
    type: readValue(slotParamId.type(slot)),
    params: Array.from({ length: PARAMS_PER_SLOT }, (_, p) =>
      readValue(slotParamId.param(slot, p)),
    ),
    bypass: readValue(slotParamId.bypass(slot)),
  }));
  const order = Array.from({ length: SLOT_COUNT }, (_, i) => i);
  const [moved] = order.splice(src, 1);
  order.splice(target, 0, moved);
  const writes: ParamWrite[] = [];
  for (let pos = 0; pos < SLOT_COUNT; pos++) {
    const from = order[pos];
    if (from === pos) continue;
    const snap = snaps[from];
    writes.push({ id: slotParamId.type(pos), value: snap.type });
    snap.params.forEach((v, p) => {
      writes.push({ id: slotParamId.param(pos, p), value: v });
    });
    writes.push({ id: slotParamId.bypass(pos), value: snap.bypass });
  }
  return writes;
}

/** Where the selected slot ends up after a move (as the plugin's shiftActiveSlot). */
export function shiftSelected(selected: number, src: number, target: number): number {
  if (selected === src) return target;
  if (src < selected && selected <= target) return selected - 1;
  if (target <= selected && selected < src) return selected + 1;
  return selected;
}
