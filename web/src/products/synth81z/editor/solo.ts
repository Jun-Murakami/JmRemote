// Operator solo, as the plugin's (Synth81Z webui op-solo.ts): no state of its own, only the
// operators' On / Off. "This operator on and the others off" is a solo; soloing the soloed
// operator again turns them all on (the On / Off from before the solo is not restored); soloing
// another moves the solo there. So a preset load or the hardware can never disagree with it.
import { useParam, useParamAccess } from '../../../core';
import { normOf, OP, OP_RANGES, opId, PANEL_OPS, type PanelOp, rawOf } from '../params';

/** The operators' On / Off (PANEL_OPS order) after soloing `op`. */
export function soloOperatorEnables(enabled: readonly boolean[], op: PanelOp): boolean[] {
  const target = PANEL_OPS.indexOf(op);
  const soloed = PANEL_OPS.every((_, i) => (enabled[i] ?? true) === (i === target));
  return PANEL_OPS.map((_, i) => soloed || i === target);
}

/** Whether `op` is soloed: on, and every other operator off. */
export function isSoloed(enabled: readonly boolean[], op: PanelOp): boolean {
  const target = PANEL_OPS.indexOf(op);
  return PANEL_OPS.every((_, i) => (enabled[i] ?? true) === (i === target));
}

/**
 * The On / Off writes that solo `op`: only the operators that change, those turned on first
 * (turning the others off first would pass through all-off, a gap in the sound).
 */
export function operatorSoloWrites(
  enabled: readonly boolean[],
  op: PanelOp,
): Array<{ op: PanelOp; on: boolean }> {
  const next = soloOperatorEnables(enabled, op);
  const changes = PANEL_OPS.filter((_, i) => next[i] !== (enabled[i] ?? true)).map((o) => ({
    op: o,
    on: next[PANEL_OPS.indexOf(o)],
  }));
  return [...changes.filter((c) => c.on), ...changes.filter((c) => !c.on)];
}

const enableOf = (value: number | undefined) => rawOf(OP_RANGES.OPERATOR_ENABLE, value ?? 1) === 1;

/** Solo for one operator: whether it is soloed now, and the toggle. */
export function useOperatorSolo(op: PanelOp) {
  const controls = {
    1: useParam(opId(1, OP.OPERATOR_ENABLE)),
    2: useParam(opId(2, OP.OPERATOR_ENABLE)),
    3: useParam(opId(3, OP.OPERATOR_ENABLE)),
    4: useParam(opId(4, OP.OPERATOR_ENABLE)),
  } as const;
  const access = useParamAccess();
  const enabled = PANEL_OPS.map((o) => enableOf(controls[o].param?.value));
  const toggle = () => {
    // Read now (not the render's values): a quick second tap sees the first one's writes.
    const now = PANEL_OPS.map((o) => enableOf(access.get(opId(o, OP.OPERATOR_ENABLE))?.value));
    for (const w of operatorSoloWrites(now, op)) {
      controls[w.op].commit(normOf(OP_RANGES.OPERATOR_ENABLE, w.on ? 1 : 0));
    }
  };
  return {
    soloed: isSoloed(enabled, op),
    toggle,
    disabled: PANEL_OPS.some((o) => controls[o].param === undefined),
  };
}
