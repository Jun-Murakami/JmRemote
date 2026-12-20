// The editor's views of Synth81Z's panel. SINGLE: Full mode (the plugin's layout) and the pages,
// which lay out a few sections for the screen (ALG: the algorithm with each operator's On / Off
// and frequency; OP1..OP4: one operator each). PERFORMANCE: the 8-part mixer, its hardware
// options and the effects.
import type { PanelOp } from '../params';

export type EditorPage =
  'full' | 'alg' | 'lfo' | 'op1' | 'op2' | 'op3' | 'op4' | 'global' | 'effect' | 'mixer' | 'option';

export const EDITOR_PAGES: readonly { page: EditorPage; label: string }[] = [
  { page: 'full', label: 'FULL' },
  { page: 'alg', label: 'ALG' },
  { page: 'lfo', label: 'LFO' },
  { page: 'op1', label: 'OP1' },
  { page: 'op2', label: 'OP2' },
  { page: 'op3', label: 'OP3' },
  { page: 'op4', label: 'OP4' },
  { page: 'global', label: 'GLOBAL' },
  { page: 'effect', label: 'EFFECT' },
];

/** PERFORMANCE's pages (the plugin shows its mixer in place of the voice editor). */
export const PERFORMANCE_PAGES: readonly { page: EditorPage; label: string }[] = [
  { page: 'mixer', label: 'MIXER' },
  { page: 'option', label: 'OPTION' },
  { page: 'effect', label: 'EFFECT' },
];

/** The operator an OPn page edits (null for the other pages). */
export function opOfPage(page: EditorPage): PanelOp | null {
  switch (page) {
    case 'op1':
      return 1;
    case 'op2':
      return 2;
    case 'op3':
      return 3;
    case 'op4':
      return 4;
    default:
      return null;
  }
}

/** Pages that edit the voice (PERFORMANCE mode has none to edit: the plugin shows its mixer). */
export const isVoicePage = (page: EditorPage): boolean =>
  page === 'alg' || page === 'lfo' || opOfPage(page) !== null;
