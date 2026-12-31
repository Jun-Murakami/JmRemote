import { arrayMove } from '@dnd-kit/sortable';
import { useEffect, useMemo, useState } from 'react';
import { useInvokeCommand, useParamSelect } from '../../core';
import {
  type EffectId,
  SLOT_COUNT,
  selectedAfterMove,
  slotParamId,
  type Unit,
  unitEffect,
  unitsFromSlots,
} from './strip';

/** How long a dropped tab stays where it was put when the plugin does not confirm the move. */
const MOVE_TIMEOUT_MS = 1500;

function useSlotNorm(slot: number): number {
  return useParamSelect(slotParamId(slot), (p) => p?.value ?? 0);
}

export interface Strip {
  /** What is in each slot. */
  units: readonly Unit[];
  /** The slot shown on this phone. The plugin window keeps its own. */
  selected: number;
  select: (slot: number) => void;
  /** Puts an effect (null: none) in the slot and shows it. */
  insert: (slot: number, effect: EffectId | null) => void;
  move: (from: number, to: number) => void;
}

export function useStrip(): Strip {
  const invoke = useInvokeCommand();
  const [selected, select] = useState(0);
  const norms = [useSlotNorm(0), useSlotNorm(1), useSlotNorm(2), useSlotNorm(3), useSlotNorm(4)];
  const key = norms.join();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` is the five values.
  const actual = useMemo(() => unitsFromSlots(norms), [key]);

  // A dropped tab stays in its new place until the plugin's answer (five values, which can arrive
  // one by one) makes it so.
  const [moved, setMoved] = useState<readonly Unit[] | null>(null);
  if (moved && moved.join() === actual.join()) setMoved(null);
  // One justified effect: a timer, for the answer that never comes.
  useEffect(() => {
    if (!moved) return;
    const timer = setTimeout(() => setMoved(null), MOVE_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [moved]);
  const units = moved ?? actual;

  return {
    units,
    selected,
    select,
    insert: (slot, effect) => {
      select(slot);
      const unit = units[slot];
      const now = unit === null ? null : unitEffect(unit).id;
      if (effect === now) return;
      invoke({ command: 'zerostrip.insertEffect', args: { slot, effect: effect ?? 'empty' } });
    },
    move: (from, to) => {
      if (from === to || from < 0 || to < 0 || from >= SLOT_COUNT || to >= SLOT_COUNT) return;
      setMoved(arrayMove([...units], from, to));
      select(selectedAfterMove(selected, from, to));
      invoke({ command: 'zerostrip.moveSlot', args: { from, to } });
    },
  };
}
