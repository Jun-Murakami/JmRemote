// "Take a photo of the QR code" on the pairing page in the Home Screen app: opens the camera for a
// photo of the hub's QR code and pairs with what it says (core/qrPhoto.ts explains why a photo).

import QrCodeScannerIcon from '@mui/icons-material/QrCodeScanner';
import Alert from '@mui/material/Alert';
import Button from '@mui/material/Button';
import { type ChangeEvent, useState } from 'react';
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
          disabled={reading}
          onChange={onPhoto}
          hidden
        />
      </Button>
      {problem && (
        <Alert severity="warning" sx={{ width: '100%', textAlign: 'left' }}>
          {PROBLEMS[problem]}
        </Alert>
      )}
    </>
  );
}
