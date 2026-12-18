// Management window of the JmRemote Hub desktop app. English only; Zero series design system
// (web/src/design).

import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CssBaseline from '@mui/material/CssBaseline';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import { ThemeProvider } from '@mui/material/styles';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import {
  monoFontFamily,
  Panel,
  ProductHeader,
  SectionLabel,
  TrackColorMark,
  zeroTheme,
} from '../design';
import { useAdminStore } from './adminStore';
import { type AdminStatus, type HostPlatform, hubApi, type HubView, type PendingApproval } from './hubApi';

const mono = { fontFamily: monoFontFamily } as const;

/** A confirmation step for actions that drop connections. */
interface PendingConfirm {
  title: string;
  body: string;
  confirmLabel: string;
  action: () => Promise<unknown>;
}

export function AdminApp() {
  const view = useAdminStore((s) => s.view);
  const commandError = useAdminStore((s) => s.commandError);
  const syncError = useAdminStore((s) => s.syncError);
  const [confirm, setConfirm] = useState<PendingConfirm | null>(null);

  return (
    <ThemeProvider theme={zeroTheme}>
      <CssBaseline />
      <Box sx={{ height: '100dvh', overflowY: 'auto', px: 2, pb: 2 }}>
        <ProductHeader name="JmRemote Hub" />
        <Stack spacing={1}>
          {syncError && <Alert severity="error">Can't read the hub's state: {syncError}</Alert>}
          {commandError && (
            <Alert severity="warning" onClose={() => useAdminStore.setState({ commandError: null })}>
              {commandError}
            </Alert>
          )}
          {view === null ? (
            <Typography variant="body2" color="text.secondary" sx={{ px: 1 }}>
              Connecting to the hub…
            </Typography>
          ) : view.status === null ? (
            <NotRunning view={view} />
          ) : (
            <Running view={view} status={view.status} onConfirm={setConfirm} />
          )}
          {view !== null && (
            <Box sx={{ textAlign: 'center' }}>
              <Button
                color="inherit"
                size="small"
                sx={{ color: 'text.secondary' }}
                onClick={() =>
                  setConfirm({
                    title: 'Quit JmRemote Hub?',
                    body: 'All phones and plugins will be disconnected, and the hub stops listening on the network.',
                    confirmLabel: 'Quit',
                    action: hubApi.quit,
                  })
                }
              >
                Quit JmRemote Hub
              </Button>
            </Box>
          )}
        </Stack>
      </Box>
      <ConfirmDialog confirm={confirm} onClose={() => setConfirm(null)} />
    </ThemeProvider>
  );
}

function NotRunning({ view }: { view: HubView }) {
  const busy = useAdminStore((s) => s.busy);
  const run = useAdminStore((s) => s.run);
  return (
    <Alert
      severity="error"
      action={
        <Button color="inherit" size="small" disabled={busy} onClick={() => run(hubApi.retryStart)}>
          Retry
        </Button>
      }
    >
      {view.error ?? 'The hub is not running.'}
    </Alert>
  );
}

function Running({
  view,
  status,
  onConfirm,
}: {
  view: HubView;
  status: AdminStatus;
  onConfirm: (c: PendingConfirm) => void;
}) {
  return (
    <>
      {status.pendingApprovals.map((p) => (
        <ApprovalCard key={p.requestId} request={p} />
      ))}
      <PairingPanel view={view} status={status} onConfirm={onConfirm} />
      <PhonesPanel status={status} onConfirm={onConfirm} />
      <PluginsPanel status={status} />
      <NoticePanel platform={view.platform} />
    </>
  );
}

function ApprovalCard({ request }: { request: PendingApproval }) {
  const busy = useAdminStore((s) => s.busy);
  const run = useAdminStore((s) => s.run);
  return (
    <Paper elevation={2} sx={{ px: 2, pt: 1.5, pb: 2, border: 1, borderColor: 'secondary.main' }}>
      <SectionLabel sx={{ color: 'secondary.main', mb: 1 }}>Connection request</SectionLabel>
      <Typography>{request.deviceName}</Typography>
      <Typography variant="caption" color="text.secondary" sx={mono}>
        {request.peerIp}
      </Typography>
      <Typography variant="h3" align="center" sx={{ ...mono, my: 1.5, letterSpacing: 4 }}>
        {request.approvalCode}
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
        Approve only if this code matches the one shown on the phone.
      </Typography>
      <Stack direction="row" spacing={1} justifyContent="flex-end">
        <Button disabled={busy} onClick={() => run(() => hubApi.reject(request.requestId))}>
          Reject
        </Button>
        <Button
          variant="contained"
          disabled={busy}
          onClick={() => run(() => hubApi.approve(request.requestId))}
        >
          Approve
        </Button>
      </Stack>
    </Paper>
  );
}

const AUTO_INTERFACE = '__auto__';

function PairingPanel({
  view,
  status,
  onConfirm,
}: {
  view: HubView;
  status: AdminStatus;
  onConfirm: (c: PendingConfirm) => void;
}) {
  const busy = useAdminStore((s) => s.busy);
  const run = useAdminStore((s) => s.run);
  const selected = view.preferredInterface ?? AUTO_INTERFACE;
  const qrSrc = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(status.qrSvg)}`;

  const changeInterface = (value: string) => {
    if (value === selected) return;
    const name = value === AUTO_INTERFACE ? null : value;
    onConfirm({
      title: 'Switch network?',
      body: 'The hub restarts. Connected phones and plugins are disconnected for a moment; plugins reconnect automatically.',
      confirmLabel: 'Switch',
      action: () => hubApi.selectInterface(name),
    });
  };

  return (
    <Panel
      label="Pair a phone"
      action={
        <Button size="small" disabled={busy} onClick={() => run(hubApi.renewQr)}>
          Renew QR code
        </Button>
      }
    >
      <Stack spacing={1.5} alignItems="center">
        <Box sx={{ position: 'relative', bgcolor: '#fff', borderRadius: 1, p: 1, lineHeight: 0 }}>
          <img
            src={qrSrc}
            alt="QR code for pairing a phone"
            width={208}
            height={208}
            style={{ opacity: status.pairTokenUsed ? 0.12 : 1 }}
          />
          {status.pairTokenUsed && (
            <Stack
              sx={{ position: 'absolute', inset: 0, color: zeroTheme.palette.background.paper, p: 2 }}
              alignItems="center"
              justifyContent="center"
              spacing={1}
            >
              <Typography align="center" fontWeight={600}>
                This QR code has been used
              </Typography>
              <Button variant="contained" size="small" disabled={busy} onClick={() => run(hubApi.renewQr)}>
                Renew QR code
              </Button>
            </Stack>
          )}
        </Box>
        <Typography variant="body2" color="text.secondary" align="center">
          Scan it with the phone's camera to open the remote in the phone's browser. Each QR code pairs one phone.
        </Typography>
        <Stack direction="row" spacing={1} alignItems="center">
          <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: 'success.main' }} />
          <Typography variant="caption" sx={mono}>
            Listening on {status.lanUrl.replace('http://', '')}
          </Typography>
        </Stack>
        <TextField
          select
          fullWidth
          size="small"
          label="Network"
          value={selected}
          disabled={busy}
          onChange={(e) => changeInterface(e.target.value)}
        >
          <MenuItem value={AUTO_INTERFACE}>Automatic ({status.lanInterface.name})</MenuItem>
          {view.interfaces.map((i) => (
            <MenuItem key={i.name} value={i.name}>
              {i.name} — {i.ip}
            </MenuItem>
          ))}
        </TextField>
      </Stack>
    </Panel>
  );
}

function PhonesPanel({ status, onConfirm }: { status: AdminStatus; onConfirm: (c: PendingConfirm) => void }) {
  const busy = useAdminStore((s) => s.busy);
  const run = useAdminStore((s) => s.run);
  const clients = status.connectedClients;
  return (
    <Panel
      label="Phones"
      action={
        clients.length > 0 && (
          <Button
            size="small"
            color="error"
            disabled={busy}
            onClick={() =>
              onConfirm({
                title: 'Disconnect all phones?',
                body: 'Each phone will need to scan a new QR code to connect again.',
                confirmLabel: 'Disconnect all',
                action: hubApi.disconnectAll,
              })
            }
          >
            Disconnect all
          </Button>
        )
      }
    >
      {clients.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          No phones yet.
        </Typography>
      ) : (
        <Stack spacing={1}>
          {clients.map((c) => (
            <Stack key={c.clientId} direction="row" alignItems="center" spacing={1}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="body2" noWrap>
                  {c.deviceName}
                </Typography>
                <Typography variant="caption" color="text.secondary" sx={mono}>
                  {c.peerIp}
                </Typography>
              </Box>
              <Chip
                size="small"
                variant="outlined"
                color={c.connected ? 'success' : 'default'}
                label={c.connected ? 'Online' : 'Offline'}
              />
              <Button size="small" color="error" disabled={busy} onClick={() => run(() => hubApi.disconnect(c.clientId))}>
                Disconnect
              </Button>
            </Stack>
          ))}
        </Stack>
      )}
    </Panel>
  );
}

function PluginsPanel({ status }: { status: AdminStatus }) {
  const instances = status.instances;
  return (
    <Panel label="Plugins">
      {instances.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          Turn on Remote in a plugin's window to see it here.
        </Typography>
      ) : (
        <Stack spacing={1}>
          {instances.map((i) => (
            <Stack key={i.instanceId} direction="row" alignItems="center" spacing={1}>
              <TrackColorMark color={i.trackColor} />
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="body2" noWrap>
                  {i.pluginName}
                </Typography>
                <Typography variant="caption" color="text.secondary" noWrap component="div">
                  {i.nickname || i.trackName || '(No Track Name)'}
                </Typography>
              </Box>
              {i.format && <Chip size="small" variant="outlined" label={i.format} />}
              <Typography variant="caption" color="text.secondary" sx={mono}>
                #{i.instanceShortId}
              </Typography>
            </Stack>
          ))}
        </Stack>
      )}
    </Panel>
  );
}

/** User-facing explanation of docs/03-security.md §3 (English version). */
function NoticePanel({ platform }: { platform: HostPlatform }) {
  return (
    <Panel label="About the connection">
      <Stack spacing={1}>
        <Typography variant="body2" color="text.secondary">
          This is a local connection without encryption (HTTPS), so the phone's browser shows a "Not secure"
          warning. Nothing is sent to the internet and no audio is transmitted, but other devices on the same
          Wi-Fi may be able to see the traffic. Use it only on a private Wi-Fi network you trust, such as at home
          or in your studio.
        </Typography>
        {platform === 'windows' && (
          <Typography variant="body2" color="text.secondary">
            On first launch, Windows Firewall asks for permission. Allow private networks only. If your Wi-Fi is set
            to Public, phones may not be able to connect.
          </Typography>
        )}
        {platform === 'macos' && (
          <Typography variant="body2" color="text.secondary">
            On first launch, macOS asks to allow incoming connections or local network access. Allow it so that
            phones can connect.
          </Typography>
        )}
      </Stack>
    </Panel>
  );
}

function ConfirmDialog({ confirm, onClose }: { confirm: PendingConfirm | null; onClose: () => void }) {
  const busy = useAdminStore((s) => s.busy);
  const run = useAdminStore((s) => s.run);
  return (
    <Dialog open={confirm !== null} onClose={onClose}>
      {confirm && (
        <>
          <DialogTitle>{confirm.title}</DialogTitle>
          <DialogContent>
            <DialogContentText sx={{ fontSize: '0.85rem' }}>{confirm.body}</DialogContentText>
          </DialogContent>
          <DialogActions>
            <Button onClick={onClose}>Cancel</Button>
            <Button
              color="error"
              disabled={busy}
              onClick={() => {
                onClose();
                void run(confirm.action);
              }}
            >
              {confirm.confirmLabel}
            </Button>
          </DialogActions>
        </>
      )}
    </Dialog>
  );
}
