// Which control the generic fallback view (ADR-09) draws for a parameter descriptor. Kept as a pure
// function so the mapping is testable without rendering.

import type { ParamDescriptor } from '../../protocol/types';
import { enumIndex, enumNorm, isOn } from '../params';

export interface SegmentOption {
  label: string;
  /** Normalized value that selects this option. */
  norm: number;
}

export type GenericControl =
  /** Continuous value: a fader with the plugin's displayText. */
  | { type: 'fader' }
  /** Two states (kind `bool`). */
  | { type: 'toggle'; on: boolean }
  /** A choice between labels (kind `enum`). */
  | { type: 'segmented'; options: SegmentOption[]; selected: number };

/**
 * - `float` → fader showing displayText
 * - `bool` → toggle (on from 0.5)
 * - `enum` with at least two labels → segmented buttons, one per label (index / (count - 1))
 * - an `enum` without usable labels, or a kind this build does not know → fader, so a newer plugin
 *   still gets a working control (receivers stay lenient, docs/02-protocol.md §7)
 */
export function controlForParam(param: ParamDescriptor): GenericControl {
  // `kind` is a closed union in the generated types, but the wire may carry newer kinds.
  const kind: string = param.kind;
  if (kind === 'bool') return { type: 'toggle', on: isOn(param.value) };
  if (kind === 'enum') {
    const labels = param.labels ?? [];
    if (labels.length >= 2) {
      return {
        type: 'segmented',
        options: labels.map((label, i) => ({ label, norm: enumNorm(i, labels.length) })),
        selected: enumIndex(param.value, labels.length),
      };
    }
  }
  return { type: 'fader' };
}
