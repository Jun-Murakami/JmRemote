/**
 * The outer margin of the plugin list and of every plugin's screen: the same on both, so nothing
 * shifts when a plugin is opened or left. 12 px, or more where the safe area needs it (landscape
 * iPhone: clear of the camera housing; viewport-fit=cover in index.html).
 */
export const screenPadding = {
  pt: 'max(12px, env(safe-area-inset-top))',
  pb: 'max(12px, env(safe-area-inset-bottom))',
  pl: 'max(12px, env(safe-area-inset-left))',
  pr: 'max(12px, env(safe-area-inset-right))',
} as const;

/** Height of the header line on both (px), whatever buttons and chips it holds. */
export const headerHeight = 40;

/** Space between the header and what is under it (theme spacing). */
export const headerGap = 1.25;
