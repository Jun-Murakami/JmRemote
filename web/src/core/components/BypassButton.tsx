import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import type { SxProps, Theme } from '@mui/material/styles';
import { BypassIcon, zeroColors } from '../../design';
import type { PublicInstanceInfo } from '../../protocol/types';
import { useRemoteStore } from '../store/remoteStore';

/**
 * Bypasses a plugin and puts it back, from the list and from its control screen. Off it is the
 * plain icon; bypassed, the icon sits dark on a yellow square (as in Cubase). Shows nothing for a
 * plugin that cannot be bypassed from the phone (`bypassed` is not listed: no BYPASS parameter).
 */
export function BypassButton({
  inst,
  label = 'Bypass',
  sx,
}: {
  inst: PublicInstanceInfo;
  /** Accessible name; the list has one button per plugin and names it. */
  label?: string;
  /** Size and the colour of the icon while the plugin is not bypassed. */
  sx?: SxProps<Theme>;
}) {
  const setBypassed = useRemoteStore((s) => s.setBypassed);
  const { instanceId, bypassed } = inst;
  if (bypassed === undefined) return null;
  return (
    <IconButton
      onClick={() => setBypassed(instanceId, !bypassed)}
      aria-label={label}
      aria-pressed={bypassed}
      title="Bypass"
      sx={[{ p: 0, touchAction: 'manipulation' }, ...(Array.isArray(sx) ? sx : [sx])]}
    >
      <Box
        component="span"
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 28,
          height: 28,
          borderRadius: 0.5,
          ...(bypassed && { bgcolor: zeroColors.bypass, color: zeroColors.onBypass }),
        }}
      >
        <BypassIcon />
      </Box>
    </IconButton>
  );
}
