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
import { BypassButton } from './BypassButton';
import { StatusChip } from './StatusChip';
import { headerGap, headerHeight, screenPadding } from './screenPadding';

interface ControlScreenProps {
  /** Product name shown in the header. */
  title: string;
  children: ReactNode;
}

/**
 * The frame of every instance control screen (docs/05 §2): full-height, non-scrolling column
 * inside the safe area; header with back, product name, Identify, Bypass (effects) and, in Demo
 * Mode, a DEMO chip.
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
      className="screen"
      sx={{
        height: '100dvh',
        display: 'flex',
        flexDirection: 'column',
        ...screenPadding,
        gap: headerGap,
        overflow: 'hidden',
      }}
    >
      <Box sx={{ minHeight: headerHeight, display: 'flex', alignItems: 'center', gap: 0.5 }}>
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
              // useFlexGap: without it Stack resets its children's margins.
              <Stack direction="row" spacing={0.75} useFlexGap sx={{ alignItems: 'center' }}>
                {/* Taller than the header's text line: the margin keeps the header's height. */}
                <Stack direction="row" sx={{ my: -0.75 }}>
                  <IconButton
                    onClick={identify}
                    aria-label="Identify"
                    title="Identify"
                    sx={{ color: 'text.secondary', touchAction: 'manipulation' }}
                  >
                    <FilterCenterFocusIcon />
                  </IconButton>
                  {info && (
                    <BypassButton
                      inst={info}
                      sx={{ color: 'text.secondary', width: 40, height: 40 }}
                    />
                  )}
                </Stack>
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
