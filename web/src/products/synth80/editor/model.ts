// What the editor panel edits: one tone at a time (the plugin's UPPER / LOWER tabs), and the
// plugin's own rules for keeping Upper and Lower in step (Synth-80 webui/src/store/toneMirror.ts):
//  - KEY MODE Whole: the per-section patch parameters (OCT SHIFT .. MOD & AFTER TOUCH) are the
//    same for both tones, so an edit on one tone is written to the other as well;
//  - switching KEY MODE to Whole copies those parameters from Upper to Lower.
// The plugin's tone LINK (an editor-only state) is not known to the phone and not applied.
import { createContext, useContext, useMemo } from 'react';
import {
  enumIndex,
  type ParamAccess,
  type ParamControl,
  useParam,
  useParamAccess,
} from '../../../core';
import {
  GLOBAL,
  SECTION,
  type SectionParam,
  slotId,
  type ToneParam,
  type ToneSlot,
} from '../params';

export const KEY_MODE_WHOLE = 0;
const KEY_MODE_STEPS = 4;

export const ToneSlotContext = createContext<ToneSlot>('upper');
export const useToneSlot = (): ToneSlot => useContext(ToneSlotContext);

/** KEY MODE as its value index (0 Whole, 1 Split-2, 2 Split-1, 3 Dual). */
export function keyModeIndex(norm: number | undefined): number {
  return enumIndex(norm ?? 0, KEY_MODE_STEPS);
}

/** A tone parameter of the tone being edited. */
export function useToneParam(name: ToneParam): ParamControl {
  return useParam(slotId(useToneSlot(), name));
}

/** Both controls in one gesture: the edit goes to `primary` and is written to `other` as well. */
export function linkedControl(primary: ParamControl, other: ParamControl): ParamControl {
  return {
    param: primary.param,
    begin: () => {
      primary.begin();
      other.begin();
    },
    set: (norm) => {
      primary.set(norm);
      other.set(norm);
    },
    end: () => {
      primary.end();
      other.end();
    },
    commit: (norm) => {
      primary.commit(norm);
      other.commit(norm);
    },
  };
}

/** A per-section patch parameter of the tone being edited (kept in step with the other in Whole). */
export function useSectionParam(name: SectionParam): ParamControl {
  const slot = useToneSlot();
  const primary = useParam(slotId(slot, name));
  const other = useParam(slotId(slot === 'upper' ? 'lower' : 'upper', name));
  const whole = keyModeIndex(useParam(GLOBAL.KEY_MODE).param?.value) === KEY_MODE_WHOLE;
  return useMemo(
    () => (whole && other.param ? linkedControl(primary, other) : primary),
    [whole, primary, other],
  );
}

/** The writes that switching KEY MODE to Whole makes: Lower's per-section values from Upper. */
export function wholeModeCopies(access: Pick<ParamAccess, 'get'>): { id: string; value: number }[] {
  const writes: { id: string; value: number }[] = [];
  for (const name of Object.keys(SECTION) as SectionParam[]) {
    const upper = access.get(slotId('upper', name));
    const lower = access.get(slotId('lower', name));
    if (upper && lower && upper.value !== lower.value) {
      writes.push({ id: lower.id, value: upper.value });
    }
  }
  return writes;
}

/** KEY MODE with the plugin's side effect: switching to Whole syncs Lower's per-section values. */
export function useKeyModeParam(): ParamControl {
  const keyMode = useParam(GLOBAL.KEY_MODE);
  const access = useParamAccess();
  return useMemo(
    () => ({
      ...keyMode,
      commit: (norm: number) => {
        keyMode.commit(norm);
        if (keyModeIndex(norm) !== KEY_MODE_WHOLE) return;
        for (const w of wholeModeCopies(access)) access.commit(w.id, w.value);
      },
    }),
    [keyMode, access],
  );
}

/** Splits the plugin's readout ("4.0k Hz", "-12.0 dB", "0.70", "Whole") into value and unit. */
export function splitReadout(text: string | undefined): { value: string; unit?: string } {
  const t = (text ?? '').trim();
  const space = t.lastIndexOf(' ');
  if (space <= 0) return { value: t };
  const unit = t.slice(space + 1);
  // A unit has no digits ("Hz", "ms", "dB", "cents", "%"); anything else is part of the value.
  if (/\d/.test(unit)) return { value: t };
  return { value: t.slice(0, space), unit };
}
