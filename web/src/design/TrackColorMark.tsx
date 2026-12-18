// The DAW track colour as a small swatch. Used by the phone (instance list, control screen
// header) and by the hub window (Plugins panel).

import Box from '@mui/material/Box';

const TRACK_COLOR = /^#[0-9a-f]{6}$/;

/**
 * The colour if it is a protocol TrackColor (`#rrggbb`, lower case), otherwise undefined. The hub
 * already checks it; checking again keeps anything else from ever reaching CSS.
 */
export function safeTrackColor(color: string | null | undefined): string | undefined {
  return color != null && TRACK_COLOR.test(color) ? color : undefined;
}

/** A round swatch of the track colour; renders nothing when there is no valid colour. */
export function TrackColorMark({ color, size = 10 }: { color?: string; size?: number }) {
  const c = safeTrackColor(color);
  if (!c) return null;
  return (
    <Box
      component="span"
      aria-hidden
      sx={{
        display: 'inline-block',
        flexShrink: 0,
        width: size,
        height: size,
        borderRadius: '50%',
        bgcolor: c,
        // Keeps very dark track colours visible on the dark panels.
        boxShadow: 'inset 0 0 0 1px rgba(255, 255, 255, 0.25)',
      }}
    />
  );
}
