// The editor's views of the panel: Full mode (the plugin's layout) and the pages, which lay out a
// few sections for the screen (added one by one: MOD, VCO, VCF, VCA, EFFECT, GLOBAL).
export type EditorMode = 'full' | 'mod';

export const EDITOR_MODES: readonly { mode: EditorMode; label: string }[] = [
  { mode: 'full', label: 'FULL' },
  { mode: 'mod', label: 'MOD' },
];
