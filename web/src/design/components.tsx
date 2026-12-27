// Building blocks of the Zero series layout: the thin header above the panels, the dark panels,
// and the small uppercase section labels.

import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import type { SxProps, Theme } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';

/**
 * Product name (primary, left) and author (right), as at the top of every Zero plugin. `detail`
 * sits right after the name (the phone puts the DAW track there).
 */
export function ProductHeader({
  name,
  detail,
  right,
}: {
  name: string;
  detail?: ReactNode;
  right?: ReactNode;
}) {
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 1,
        px: 1,
        py: 0.5,
      }}
    >
      <Box sx={{ flexGrow: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 1 }}>
        <Typography variant="body2" component="div" sx={{ flexShrink: 0, color: 'primary.main', fontWeight: 600 }}>
          {name}
        </Typography>
        {detail}
      </Box>
      {right ?? (
        <Typography variant="caption" color="textSecondary">
          by Jun Murakami
        </Typography>
      )}
    </Box>
  );
}

/** Small uppercase label above a group of controls (fader labels, "Input" in the web demos). */
export function SectionLabel({ children, sx }: { children: ReactNode; sx?: SxProps<Theme> }) {
  return (
    <Typography
      variant="caption"
      component="div"
      sx={{
        color: 'text.secondary',
        fontWeight: 600,
        letterSpacing: 1,
        textTransform: 'uppercase',
        fontSize: '0.65rem',
        ...sx,
      }}
    >
      {children}
    </Typography>
  );
}

/** A dark panel with an optional label row (label left, actions right). */
export function Panel({
  label,
  action,
  children,
  sx,
}: {
  label?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  sx?: SxProps<Theme>;
}) {
  return (
    <Paper elevation={2} sx={{ px: 2, pt: 1.5, pb: 2, ...sx }}>
      {(label || action) && (
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', minHeight: 30, mb: 1 }}>
          {label && <SectionLabel>{label}</SectionLabel>}
          {action}
        </Box>
      )}
      {children}
    </Paper>
  );
}

/**
 * Three lines: the sign that a row or card can be dragged to reorder it (the phone's plugin list
 * and the hub window's Plugins panel).
 */
export function DragHandleIcon({ size = 20 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <path d="M3 5.5h14M3 10h14M3 14.5h14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

/** Bypass, drawn as in Cubase: a bar over a square. */
export function BypassIcon({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M5 5.5h14" stroke="currentColor" strokeWidth="2.2" />
      <rect x="6.1" y="10.1" width="11.8" height="8.8" fill="none" stroke="currentColor" strokeWidth="2.2" />
    </svg>
  );
}
