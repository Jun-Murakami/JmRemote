import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { monoFontFamily } from '../../design';
import { insetSurface } from '../components/surfaces';
import type { DemoInstance } from '../demo/types';
import { useRemoteStore } from '../store/remoteStore';

interface PairingViewProps {
  /** Simulated instances for the Demo Mode button (assembled by the app from the products). */
  demoInstances: readonly DemoInstance[];
}

export function PairingView({ demoInstances }: PairingViewProps) {
  const phase = useRemoteStore((s) => s.phase);
  const approvalCode = useRemoteStore((s) => s.approvalCode);
  const errorMessage = useRemoteStore((s) => s.errorMessage);
  const enterDemoMode = useRemoteStore((s) => s.enterDemoMode);

  return (
    <Box
      sx={{
        height: '100dvh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        p: 2.5,
        pt: 'max(20px, env(safe-area-inset-top))',
        pb: 'max(20px, env(safe-area-inset-bottom))',
        // Landscape iPhone: keep clear of the camera housing (viewport-fit=cover in index.html).
        pl: 'max(20px, env(safe-area-inset-left))',
        pr: 'max(20px, env(safe-area-inset-right))',
      }}
    >
      <Paper
        elevation={2}
        sx={{
          width: '100%',
          maxWidth: 420,
          p: 3,
          borderRadius: 2.5,
        }}
      >
        <Stack spacing={2.5} alignItems="center" textAlign="center">
          <Typography
            variant="h5"
            sx={{ color: 'primary.main', fontWeight: 700, letterSpacing: 1 }}
          >
            JmRemote
          </Typography>

          {phase === 'connecting' && (
            <>
              <CircularProgress size={32} />
              <Typography variant="body2" color="text.secondary">
                Connecting to JmRemote Hub on your computer…
              </Typography>
            </>
          )}

          {phase === 'pending_approval' && (
            <>
              <Typography variant="body1" sx={{ fontWeight: 600 }}>
                Approve this phone on your computer
              </Typography>
              <Typography
                variant="h4"
                sx={{
                  fontFamily: monoFontFamily,
                  color: 'secondary.main',
                  bgcolor: insetSurface,
                  px: 3,
                  py: 1.5,
                  borderRadius: 2,
                  letterSpacing: 3,
                }}
              >
                {approvalCode ?? '---'}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                Check that the JmRemote Hub window on your computer shows the same code, then click
                Approve there.
              </Typography>
            </>
          )}

          {phase === 'reconnecting' && (
            <>
              <CircularProgress size={28} color="secondary" />
              <Typography variant="body2" color="secondary">
                Reconnecting…
              </Typography>
            </>
          )}

          {(phase === 'idle' || phase === 'fatal_auth') && (
            <>
              {errorMessage && (
                <Alert severity="warning" sx={{ width: '100%', textAlign: 'left' }}>
                  {errorMessage}
                </Alert>
              )}
              <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.6 }}>
                Start JmRemote Hub on your computer and scan the QR code it shows with your phone's
                camera.
              </Typography>
              <Button
                variant="contained"
                fullWidth
                size="large"
                onClick={() => enterDemoMode(demoInstances)}
                sx={{ fontWeight: 700, touchAction: 'manipulation' }}
              >
                Try Demo Mode (offline)
              </Button>
            </>
          )}
        </Stack>
      </Paper>
    </Box>
  );
}
