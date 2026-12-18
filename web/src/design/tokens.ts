// Raw values of the Zero series design system (see theme.ts). Prefer theme keys in `sx`
// (`primary.main`, `background.paper`, ...); use these where a theme key does not exist
// (canvas drawing, CSS files, inline SVG).

export const zeroColors = {
  primary: '#4fc3f7',
  primaryLight: '#8bf6ff',
  primaryDark: '#0093c4',
  /** Amber accent (secondary). */
  accent: '#ffab00',
  /** Slate window background behind the panels. */
  windowBackground: '#606F77',
  /** Dark panel surface (MUI Paper). */
  panel: '#252525',
  textPrimary: '#e0e0e0',
  textSecondary: '#a0a0a0',
  /** Keyboard focus ring. */
  focus: '#40c4ff',
} as const;

/** Numbers, codes, addresses and times (as in MixCompare's playlist durations). */
export const monoFontFamily = '"Red Hat Mono", ui-monospace, monospace';
