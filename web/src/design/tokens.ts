// Raw values of the Zero series design system (see theme.ts). Prefer theme keys in `sx`
// (`primary.main`, `background.paper`, ...); use these where a theme key does not exist
// (canvas drawing, CSS files, inline SVG).

export const zeroColors = {
  primary: '#4fc3f7',
  primaryLight: '#8bf6ff',
  primaryDark: '#0093c4',
  /** Amber accent (secondary). */
  accent: '#ffab00',
  /** A bypassed plugin: the yellow square behind the bypass icon, and the icon on it. */
  bypass: '#fdd835',
  onBypass: '#1a1a1a',
  /** Slate window background behind the panels. */
  windowBackground: '#606F77',
  /** Dark panel surface (MUI Paper). */
  panel: '#252525',
  textPrimary: '#e0e0e0',
  textSecondary: '#a0a0a0',
  /** Keyboard focus ring. */
  focus: '#40c4ff',
} as const;

/**
 * Controls of the Zero series plugins (ParameterFader / GainFader, VUMeter, value inputs), as in
 * their webui sources. Shared by every product view so the phone matches the plugin windows.
 */
export const zeroControlColors = {
  /** Fader rail (the unfilled slot). */
  faderRail: '#1a1a1a',
  /** Outline of the fader rail and of value boxes. */
  faderRailBorder: '#404040',
  /** Value box (number field under a fader). */
  valueBox: '#252525',
  /** Meter well behind the bar. */
  meterBackground: '#333333',
  /** Short tick lines inside a meter bar. */
  meterTick: '#666666',
  /** Meter gradient, bottom to top. */
  meterLow: '#4fc3f7',
  meterWarn: '#ffeb3b',
  meterClip: '#ff5252',
  /** Scale labels and lines beside meters. */
  scaleLine: '#bdbdbd',
  scaleText: '#e0e0e0',
} as const;

/** Numbers, codes, addresses and times (as in MixCompare's playlist durations). */
export const monoFontFamily = '"Red Hat Mono", ui-monospace, monospace';
