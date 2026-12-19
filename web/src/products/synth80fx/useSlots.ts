// The five effect slots of the open Synth-80 FX as parameter controls (one useParam per
// parameter; the slot count is fixed, so the hook order never changes).

import { type ParamControl, useParam } from '../../core';
import { slotParamId } from './meta';

export interface SlotControls {
  slot: number;
  type: ParamControl;
  /** P0..P7, by offset. */
  params: ParamControl[];
  bypass: ParamControl;
}

function useSlot(slot: number): SlotControls {
  const type = useParam(slotParamId.type(slot));
  const p0 = useParam(slotParamId.param(slot, 0));
  const p1 = useParam(slotParamId.param(slot, 1));
  const p2 = useParam(slotParamId.param(slot, 2));
  const p3 = useParam(slotParamId.param(slot, 3));
  const p4 = useParam(slotParamId.param(slot, 4));
  const p5 = useParam(slotParamId.param(slot, 5));
  const p6 = useParam(slotParamId.param(slot, 6));
  const p7 = useParam(slotParamId.param(slot, 7));
  const bypass = useParam(slotParamId.bypass(slot));
  return { slot, type, params: [p0, p1, p2, p3, p4, p5, p6, p7], bypass };
}

/** Slots 1..5 (written out: hooks may not run in a loop). */
export function useSlots(): SlotControls[] {
  const s0 = useSlot(0);
  const s1 = useSlot(1);
  const s2 = useSlot(2);
  const s3 = useSlot(3);
  const s4 = useSlot(4);
  return [s0, s1, s2, s3, s4];
}

/** Every slot control by protocol parameter id (for the multi-parameter writes). */
export function controlsById(slots: readonly SlotControls[]): Map<string, ParamControl> {
  const map = new Map<string, ParamControl>();
  for (const s of slots) {
    map.set(slotParamId.type(s.slot), s.type);
    s.params.forEach((c, p) => {
      map.set(slotParamId.param(s.slot, p), c);
    });
    map.set(slotParamId.bypass(s.slot), s.bypass);
  }
  return map;
}
