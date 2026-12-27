// "Take a photo of the QR code" on the pairing page in the Home Screen app: opens the camera for a
// photo of the hub's QR code and pairs with what it says (core/qrPhoto.ts explains why a photo).

import QrCodeScannerIcon from '@mui/icons-material/QrCodeScanner';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { type ChangeEvent, useId, useState } from 'react';
import { type PairQr, parsePairQr, readQrPhoto } from '../qrPhoto';
import { useRemoteStore } from '../store/remoteStore';

type Problem = 'unreadable' | Exclude<PairQr['kind'], 'pair'>;

const PROBLEMS: Record<Problem, string> = {
  unreadable:
    "Couldn't find a QR code in the photo. Move closer so that the code fills most of the photo, and keep it sharp.",
  notPairing: 'That is not the QR code of JmRemote Hub.',
  otherAddress:
    'This QR code is for another address than this icon opens. Scan it with the Camera app, then add JmRemote to the Home Screen again.',
};

export function ScanQrButton() {
  const connectWithPairToken = useRemoteStore((s) => s.connectWithPairToken);
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);
  const hintId = useId();

  const onPhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const photo = input.files?.[0];
    if (!photo) return;
    setProblem(null);
    setReading(true);
    // A photo the browser cannot open is as good as one without a code.
    const text = await readQrPhoto(photo).catch(() => null);
    // The same photo again has to be a change too.
    input.value = '';
    setReading(false);
    const qr = text === null ? null : parsePairQr(text, window.location.host);
    if (qr?.kind === 'pair') connectWithPairToken(qr.pairToken, qr.hubId);
    else setProblem(qr?.kind ?? 'unreadable');
  };

  return (
    <>
      {/* The camera that opens is the phone's own and cannot say this: people wait for it to
          recognize the code by itself, as the Camera app does. */}
      <Stack spacing={1} sx={{ width: '100%' }}>
        <Button
          component="label"
          variant="contained"
          fullWidth
          disabled={reading}
          startIcon={<QrCodeScannerIcon />}
          sx={{ fontWeight: 700, touchAction: 'manipulation' }}
        >
          {reading ? 'Reading the photo…' : 'Take a photo of the QR code'}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            aria-describedby={hintId}
            disabled={reading}
            onChange={onPhoto}
            hidden
          />
        </Button>
        <Typography id={hintId} variant="body2" sx={{ color: 'secondary.main', fontWeight: 700 }}>
          The code is not recognized automatically. Press the shutter button to take a photo.
        </Typography>
      </Stack>
      {problem && (
        <Alert severity="warning" sx={{ width: '100%', textAlign: 'left' }}>
          {PROBLEMS[problem]}
        </Alert>
      )}
    </>
  );
}
