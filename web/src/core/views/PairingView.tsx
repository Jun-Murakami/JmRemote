import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { type FormEvent, useState } from 'react';
import { monoFontFamily } from '../../design';
import { AddToHomeScreenButton } from '../components/AddToHomeScreen';
import { DisplayDiagnostics, StaleHomeScreenNotice } from '../components/HomeScreenNotice';
import { ScanQrButton } from '../components/ScanQrButton';
import { insetSurface } from '../components/surfaces';
import type { DemoInstance } from '../demo/types';
import { isStandaloneApp, normalizePairCode } from '../pairCode';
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
  // The Camera app opens the QR code in Safari, not here: the Home Screen app reads a photo of it.
  const [standalone] = useState(isStandaloneApp);
  const demoButton = (
    <Button
      variant="outlined"
      fullWidth
      onClick={() => enterDemoMode(demoInstances)}
      sx={{ fontWeight: 700, touchAction: 'manipulation' }}
    >
      Try Demo Mode
    </Button>
  );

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
        <Stack spacing={2.5} sx={{ alignItems: 'center', textAlign: 'center' }}>
          <Typography
            variant="h5"
            sx={{ color: 'primary.main', fontWeight: 700, letterSpacing: 1 }}
          >
            JmRemote
          </Typography>

          {phase === 'connecting' && (
            <>
              <CircularProgress size={32} />
              <Typography variant="body2" color="textSecondary">
                Connecting to JmRemote Hub on your computer…
              </Typography>
              {demoButton}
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
              <Typography variant="caption" color="textSecondary">
                Check that the JmRemote Hub window on your computer shows the same code, then click
                Approve there.
              </Typography>
              {demoButton}
              <AddToHomeScreenButton />
            </>
          )}

          {/* Quiet on purpose: grey text only, no spinner (it may wait a while for the hub). */}
          {phase === 'reconnecting' && (
            <>
              <Typography variant="body2" color="textSecondary">
                Reconnecting…
              </Typography>
              {demoButton}
            </>
          )}

          {(phase === 'idle' || phase === 'fatal_auth') && (
            <>
              <StaleHomeScreenNotice />
              {errorMessage && (
                <Alert severity="warning" sx={{ width: '100%', textAlign: 'left' }}>
                  {errorMessage}
                </Alert>
              )}
              <Typography variant="body2" color="textSecondary" sx={{ lineHeight: 1.6 }}>
                {standalone
                  ? 'Take a photo of the QR code in JmRemote Hub on your computer, or enter the code shown under it.'
                  : "Start JmRemote Hub on your computer and scan the QR code it shows with your phone's camera, or enter the code shown under it."}
              </Typography>
              {standalone && (
                <>
                  <ScanQrButton />
                  <Typography variant="body2" color="textSecondary">
                    - OR -
                  </Typography>
                </>
              )}
              <PairCodeForm />
              {demoButton}
              <AddToHomeScreenButton />
              <DisplayDiagnostics />
            </>
          )}
        </Stack>
      </Paper>
    </Box>
  );
}

/** The code from the hub window (`4F7K-9QX2`); case, spaces and the hyphen do not matter. */
function PairCodeForm() {
  const connectWithPairCode = useRemoteStore((s) => s.connectWithPairCode);
  const [text, setText] = useState('');
  const [invalid, setInvalid] = useState(false);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const code = normalizePairCode(text);
    if (!code) {
      setInvalid(true);
      return;
    }
    connectWithPairCode(code);
  };

  return (
    <Box component="form" onSubmit={submit} sx={{ width: '100%' }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
        <TextField
          fullWidth
          size="small"
          label="Pairing code"
          placeholder="XXXX-XXXX"
          value={text}
          error={invalid}
          helperText={invalid ? '8 letters and digits, shown under the QR code' : ' '}
          onChange={(e) => {
            setText(e.target.value.toUpperCase());
            setInvalid(false);
          }}
          slotProps={{
            htmlInput: {
              autoCapitalize: 'characters',
              autoComplete: 'off',
              autoCorrect: 'off',
              spellCheck: false,
              maxLength: 12,
              style: { fontFamily: monoFontFamily, letterSpacing: 2, textAlign: 'center' },
            },
          }}
        />
        <Button
          type="submit"
          variant="contained"
          disabled={text.trim().length === 0}
          sx={{ fontWeight: 700, height: 40, flexShrink: 0, touchAction: 'manipulation' }}
        >
          Connect
        </Button>
      </Stack>
    </Box>
  );
}
