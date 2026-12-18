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
                PC の JmRemote Hub に接続しています…
              </Typography>
            </>
          )}

          {phase === 'pending_approval' && (
            <>
              <Typography variant="body1" sx={{ fontWeight: 600 }}>
                PC 側で接続を許可してください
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
                PC の JmRemote Hub
                管理画面に表示されたコードと一致することを確認して「許可」を押してください。
              </Typography>
            </>
          )}

          {phase === 'reconnecting' && (
            <>
              <CircularProgress size={28} color="secondary" />
              <Typography variant="body2" color="secondary">
                再接続しています…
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
                PC で JmRemote Hub を起動し、表示された QR
                コードをスマホのカメラで読み取って接続してください。
              </Typography>
              <Button
                variant="contained"
                fullWidth
                size="large"
                onClick={() => enterDemoMode(demoInstances)}
                sx={{ fontWeight: 700, touchAction: 'manipulation' }}
              >
                Demo Mode で試す（オフライン）
              </Button>
            </>
          )}
        </Stack>
      </Paper>
    </Box>
  );
}
