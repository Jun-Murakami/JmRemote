// The editor's views of the panel: Full mode (the plugin's layout) and the pages, which lay out a
// few sections for the screen.
export type EditorMode = 'full' | 'mod' | 'vco' | 'vcf' | 'vca' | 'effect' | 'global';

export const EDITOR_MODES: readonly { mode: EditorMode; label: string }[] = [
  { mode: 'full', label: 'FULL' },
  { mode: 'mod', label: 'MOD' },
  { mode: 'vco', label: 'VCO' },
  { mode: 'vcf', label: 'VCF' },
  { mode: 'vca', label: 'VCA' },
  { mode: 'global', label: 'GLOBAL' },
  { mode: 'effect', label: 'EFFECT' },
];
