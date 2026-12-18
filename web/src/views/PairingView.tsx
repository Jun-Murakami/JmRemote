import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useRemoteStore } from '../store/remoteStore';

export function PairingView() {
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
        sx={{
          width: '100%',
          maxWidth: 420,
          p: 3,
          bgcolor: '#252c31',
          borderRadius: 2.5,
          border: '1px solid #333e45',
        }}
      >
        <Stack spacing={2.5} alignItems="center" textAlign="center">
          <Typography variant="h5" sx={{ color: '#4fc3f7', fontWeight: 700, letterSpacing: 1 }}>
            JmRemote
          </Typography>

          {phase === 'connecting' && (
            <>
              <CircularProgress size={32} sx={{ color: '#4fc3f7' }} />
              <Typography variant="body2" sx={{ color: '#b0bec5' }}>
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
                className="mono"
                sx={{
                  color: '#ffab00',
                  bgcolor: '#14191c',
                  px: 3,
                  py: 1.5,
                  borderRadius: 2,
                  letterSpacing: 3,
                }}
              >
                {approvalCode ?? '---'}
              </Typography>
              <Typography variant="caption" sx={{ color: '#90a4ae' }}>
                PC の JmRemote Hub 管理画面に表示されたコードと一致することを確認して「許可」を押してください。
              </Typography>
            </>
          )}

          {phase === 'reconnecting' && (
            <>
              <CircularProgress size={28} sx={{ color: '#ffab00' }} />
              <Typography variant="body2" sx={{ color: '#ffab00' }}>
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
              <Typography variant="body2" sx={{ color: '#b0bec5', lineHeight: 1.6 }}>
                PC で JmRemote Hub を起動し、表示された QR コードをスマホのカメラで読み取って接続してください。
              </Typography>
              <Button
                variant="contained"
                fullWidth
                size="large"
                onClick={enterDemoMode}
                sx={{
                  bgcolor: '#4fc3f7',
                  color: '#0c1317',
                  fontWeight: 700,
                  touchAction: 'manipulation',
                }}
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
