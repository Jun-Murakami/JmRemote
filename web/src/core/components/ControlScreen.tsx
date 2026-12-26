import FilterCenterFocusIcon from '@mui/icons-material/FilterCenterFocus';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import { ProductHeader, TrackColorMark } from '../../design';
import { useActiveInstance, useDemoMode } from '../hooks';
import { instanceLabel } from '../instanceLabel';
import { StatusChip } from './StatusChip';

interface ControlScreenProps {
  /** Product name shown in the header. */
  title: string;
  children: ReactNode;
}

/**
 * The frame of every instance control screen (docs/05 §2): full-height, non-scrolling column
 * inside the safe area; header with back, product name, Identify and, in Demo Mode, a DEMO chip.
 * No connection state otherwise: the screen is only there while connected, and a lost connection
 * takes the phone to "Reconnecting…" and a closed plugin back to the list. When
 * the plugin is closed the controls lock and the phone goes back to the list, which says so
 * (remoteStore: listNotice). Product views fill in the rest.
 */
export function ControlScreen({ title, children }: ControlScreenProps) {
  const { info, leave, identify } = useActiveInstance();
  const demo = useDemoMode();
  const label = info ? instanceLabel(info) : undefined;
  return (
    <Box
      sx={{
        height: '100dvh',
        display: 'flex',
        flexDirection: 'column',
        p: 1.5,
        pt: 'max(12px, env(safe-area-inset-top))',
        pb: 'max(12px, env(safe-area-inset-bottom))',
        // Landscape iPhone: keep clear of the camera housing (viewport-fit=cover in index.html).
        pl: 'max(12px, env(safe-area-inset-left))',
        pr: 'max(12px, env(safe-area-inset-right))',
        gap: 1.25,
        overflow: 'hidden',
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        <Button
          size="small"
          variant="outlined"
          onClick={leave}
          sx={{ flexShrink: 0, touchAction: 'manipulation' }}
        >
          ← Back
        </Button>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <ProductHeader
            name={title}
            detail={
              label && (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
                  <TrackColorMark color={label.trackColor} size={8} />
                  {label.placeholder ? (
                    // Narrow header: only "No Track Name" may be cut, never the number.
                    <>
                      <Typography
                        variant="caption"
                        color="textSecondary"
                        noWrap
                        sx={{ fontStyle: 'italic' }}
                      >
                        No Track Name
                      </Typography>
                      <Typography
                        variant="caption"
                        color="textSecondary"
                        sx={{ fontStyle: 'italic', flexShrink: 0 }}
                      >
                        {label.shortId}
                      </Typography>
                    </>
                  ) : (
                    <Typography variant="caption" color="textSecondary" noWrap>
                      {label.track}
                    </Typography>
                  )}
                </Box>
              )
            }
            right={
              <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
                {/* Taller than the header's text line: the margin keeps the header's height. */}
                <IconButton
                  onClick={identify}
                  aria-label="Identify"
                  title="Identify"
                  sx={{ color: 'text.secondary', my: -0.75, touchAction: 'manipulation' }}
                >
                  <FilterCenterFocusIcon />
                </IconButton>
                {demo && <StatusChip label="DEMO" demo />}
              </Stack>
            }
          />
        </Box>
      </Box>

      {children}
    </Box>
  );
}
