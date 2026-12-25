import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { type ReactNode, useState } from 'react';
import { type HomeScreenPlatform, homeScreenPlatform } from '../homeScreen';
import { isStandaloneApp } from '../pairCode';

/**
 * "Add to Home Screen" for the pairing and disconnected screens (not while in use, where space
 * matters). No page can open the browser's own dialog: Safari has no beforeinstallprompt and
 * Chrome offers it only over https, so this explains the steps for the phone in hand. Hidden in
 * a Home Screen app and on desktop browsers.
 */
export function AddToHomeScreenButton() {
  const [platform] = useState(() => (isStandaloneApp() ? null : homeScreenPlatform()));
  const [open, setOpen] = useState(false);
  if (!platform) return null;
  return (
    <>
      <Button
        size="small"
        onClick={() => setOpen(true)}
        startIcon={<PlusSquareIcon />}
        sx={{ touchAction: 'manipulation' }}
      >
        Add to Home Screen
      </Button>
      <AddToHomeScreenDialog platform={platform} open={open} onClose={() => setOpen(false)} />
    </>
  );
}

function AddToHomeScreenDialog({
  platform,
  open,
  onClose,
}: {
  platform: HomeScreenPlatform;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1.5, pb: 1 }}>
        <Box
          component="img"
          src="/icons/apple-touch-icon.png"
          alt=""
          sx={{ width: 40, height: 40, borderRadius: '9px', flexShrink: 0 }}
        />
        Add JmRemote to the Home Screen
      </DialogTitle>
      <DialogContent>
        {platform === 'ios' ? (
          <Steps>
            <Step n={1}>
              Tap <b>•••</b> next to the address bar, then <b>Share</b>. (In older iOS versions, tap
              the Share button in the toolbar.)
            </Step>
            <Step n={2}>
              Scroll down and tap <b>Add to Home Screen</b>.
            </Step>
            <Step n={3}>
              Keep <b>Open as Web App</b> on and tap <b>Add</b>.
            </Step>
            <Step n={4}>
              Open JmRemote from the Home Screen and pair once more with the code shown under the QR
              code in JmRemote Hub. The Home Screen app keeps its own storage, separate from Safari.
            </Step>
          </Steps>
        ) : (
          <Steps>
            <Step n={1}>
              Tap <b>⋮</b> at the top right of Chrome.
            </Step>
            <Step n={2}>
              Tap <b>Add to Home screen</b>, then <b>Add</b>.
            </Step>
            <Step n={3}>
              Open JmRemote from the Home Screen. It opens in Chrome and connects as it does here.
            </Step>
          </Steps>
        )}
        {platform === 'ios' && (
          <Typography variant="caption" color="textSecondary" component="p" sx={{ mt: 2 }}>
            Tip: <b>Edit Actions</b> at the bottom of the Share menu can move Add to Home Screen to
            the top.
          </Typography>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} sx={{ fontWeight: 700 }}>
          Got it
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function Steps({ children }: { children: ReactNode }) {
  return <Stack spacing={1.25}>{children}</Stack>;
}

function Step({ n, children }: { n: number; children: ReactNode }) {
  return (
    <Stack direction="row" spacing={1.25} sx={{ alignItems: 'flex-start' }}>
      <Box
        sx={{
          width: 22,
          height: 22,
          flexShrink: 0,
          borderRadius: '50%',
          bgcolor: 'primary.main',
          color: 'background.paper',
          fontSize: '0.75rem',
          fontWeight: 700,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          mt: '1px',
        }}
      >
        {n}
      </Box>
      <Typography variant="body2" sx={{ lineHeight: 1.55 }}>
        {children}
      </Typography>
    </Stack>
  );
}

function PlusSquareIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <rect
        x="2.5"
        y="2.5"
        width="15"
        height="15"
        rx="4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
      />
      <path d="M10 6.5v7M6.5 10h7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
