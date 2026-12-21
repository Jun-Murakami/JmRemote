// Management window of the JmRemote Hub desktop app. English only; Zero series design system
// (web/src/design).
//
// Two columns that fit the window without scrolling: pairing, devices and notes on the left;
// the plugins on the right (each column scrolls on its own if it ever overflows). Quit is a
// footer outside every scrolling area. A narrow window stacks the columns and scrolls them
// together, still above the footer.

import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { restrictToVerticalAxis } from '@dnd-kit/modifiers';
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import CssBaseline from '@mui/material/CssBaseline';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import { ThemeProvider } from '@mui/material/styles';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { moveId } from '../core/instanceOrder';
import {
  DragHandleIcon,
  monoFontFamily,
  Panel,
  ProductHeader,
  TrackColorMark,
  zeroTheme,
} from '../design';
import type { PublicInstanceInfo } from '../protocol/generated/messages';
import { useAdminStore } from './adminStore';
import { LicenseDialog } from './LicenseDialog';
import { type AdminStatus, type HostPlatform, hubApi, type HubView, type PendingApproval } from './hubApi';

const mono = { fontFamily: monoFontFamily } as const;

/** Side of the QR image (px). With the text beside it, the pairing panel stays short. */
const QR_SIZE = 152;

/** Below this window width the two columns are stacked (and the page scrolls). */
const TWO_COLUMNS = '@media (min-width: 720px)';

/**
 * In the app on a Mac the window has no title bar of its own (tauri.conf.json: titleBarStyle
 * Overlay, hiddenTitle): the close / minimise / zoom buttons sit at the left of the header, which
 * leaves them room and moves the window when dragged (a double click zooms, as a title bar does).
 * Windows and the browser preview keep the plain header under their own title bar.
 */
const OVERLAY_TITLE_BAR =
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window && /Macintosh/.test(navigator.userAgent);
/** Room for the window buttons, on top of the page's own 24 px: they end about 70 px from the edge. */
const WINDOW_BUTTONS_ROOM = 60;
/** The header row's height there: the window buttons are centred 16 px from the top. */
const OVERLAY_HEADER_HEIGHT = 32;

/**
 * The credit and the Quit button are as bright as the plugins' credit. The plugins' webui (MUI 9)
 * no longer reads Typography's `color="text.secondary"`, so their credit shows in the body text
 * colour (#e0e0e0); here (MUI 7) the same prop would draw it dimmer (#a0a0a0).
 */
const CREDIT_COLOR = 'text.primary';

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
  const [licenseOpen, setLicenseOpen] = useState(false);

  return (
    <ThemeProvider theme={zeroTheme}>
      <CssBaseline enableColorScheme />
      <Box sx={{ height: '100dvh', display: 'flex', flexDirection: 'column', px: 2 }}>
        <Box
          data-tauri-drag-region={OVERLAY_TITLE_BAR ? 'deep' : undefined}
          sx={
            OVERLAY_TITLE_BAR
              ? {
                  pl: `${WINDOW_BUTTONS_ROOM}px`,
                  minHeight: OVERLAY_HEADER_HEIGHT,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'center',
                  userSelect: 'none',
                }
              : undefined
          }
        >
          <ProductHeader
            name="JmRemote Hub"
            right={
              // As in the plugins: the credit opens the About / licence dialog. A button for the
              // keyboard, and so that a click on it never starts a window drag.
              <Typography
                variant="caption"
                color={CREDIT_COLOR}
                role="button"
                tabIndex={0}
                onClick={() => setLicenseOpen(true)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setLicenseOpen(true);
                  }
                }}
                title="Licenses"
                sx={{ cursor: 'pointer' }}
              >
                by Jun Murakami
              </Typography>
            }
          />
        </Box>
        {/* Everything between the header and the footer; only this part may scroll. */}
        <Box
          sx={{
            flex: 1,
            minHeight: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: 1,
            overflowY: 'auto',
            [TWO_COLUMNS]: { overflowY: 'hidden' },
          }}
        >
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
        </Box>
        {view !== null && <QuitFooter onConfirm={setConfirm} />}
      </Box>
      <ConfirmDialog confirm={confirm} onClose={() => setConfirm(null)} />
      <LicenseDialog open={licenseOpen} onClose={() => setLicenseOpen(false)} />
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
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: 'minmax(0, 1fr)',
        gap: 1.5,
        [TWO_COLUMNS]: {
          flex: 1,
          minHeight: 0,
          gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)',
        },
      }}
    >
      <Stack spacing={1.25} sx={{ minHeight: 0, [TWO_COLUMNS]: { overflowY: 'auto' } }}>
        {/* A request consumes the QR code, so its card takes the QR code's place. */}
        {status.pendingApprovals.length > 0 ? (
          status.pendingApprovals.map((p) => <ApprovalCard key={p.requestId} request={p} />)
        ) : (
          <PairingPanel view={view} status={status} onConfirm={onConfirm} />
        )}
        <DevicesPanel status={status} onConfirm={onConfirm} />
        <NoticePanel platform={view.platform} />
      </Stack>
      <PluginsPanel status={status} />
    </Box>
  );
}

/** Footer of the window: always visible, never part of a scrolling area; Quit sits at the right. */
function QuitFooter({ onConfirm }: { onConfirm: (c: PendingConfirm) => void }) {
  return (
    <Box component="footer" sx={{ flexShrink: 0, textAlign: 'right', py: 0.75 }}>
      <Button
        color="inherit"
        size="small"
        sx={{ color: CREDIT_COLOR }}
        onClick={() =>
          onConfirm({
            title: 'Quit JmRemote Hub?',
            body: 'All devices and plugins will be disconnected, and the hub stops listening on the network.',
            confirmLabel: 'Quit',
            action: hubApi.quit,
          })
        }
      >
        Quit JmRemote Hub
      </Button>
    </Box>
  );
}

function ApprovalCard({ request }: { request: PendingApproval }) {
  const busy = useAdminStore((s) => s.busy);
  const run = useAdminStore((s) => s.run);
  const [remember, setRemember] = useState(true);
  const [replace, setReplace] = useState(true);
  const replaces = request.replaces;
  return (
    <Panel
      label={<Box component="span" sx={{ color: 'secondary.main' }}>Connection request</Box>}
      sx={{ border: 1, borderColor: 'secondary.main' }}
    >
      <Stack direction="row" spacing={1} alignItems="baseline" sx={{ minWidth: 0 }}>
        <Typography noWrap sx={{ minWidth: 0 }}>
          {request.deviceName}
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ ...mono, flexShrink: 0 }}>
          {request.peerIp}
        </Typography>
      </Stack>
      <Typography variant="h4" align="center" sx={{ ...mono, my: 1.5, letterSpacing: 4 }}>
        {request.approvalCode}
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        Approve only if this code matches the one shown on the device.
      </Typography>
      {(() => {
        const rememberBox = request.canRemember ? (
          <FormControlLabel
            sx={{ flex: 1, minWidth: 0, mr: 0 }}
            control={
              <Checkbox
                size="small"
                checked={remember}
                disabled={busy}
                onChange={(e) => setRemember(e.target.checked)}
              />
            }
            label={
              <Typography variant="body2" title="It reconnects without the QR code until you forget it in Devices.">
                Remember this device
              </Typography>
            }
          />
        ) : (
          <Box sx={{ flex: 1 }} />
        );
        const buttons = (
          <>
            <Button disabled={busy} onClick={() => run(() => hubApi.reject(request.requestId))}>
              Reject
            </Button>
            <Button
              variant="contained"
              disabled={busy}
              onClick={() =>
                run(() =>
                  hubApi.approve(
                    request.requestId,
                    request.canRemember && remember,
                    replaces.length > 0 && remember && replace,
                  ),
                )
              }
            >
              Approve
            </Button>
          </>
        );
        if (!request.canRemember || replaces.length === 0) {
          return (
            <Stack direction="row" spacing={1} alignItems="center">
              {rememberBox}
              {buttons}
            </Stack>
          );
        }
        // An older entry of this phone: Remember, then (only with it) Replace, then the buttons.
        return (
          <Stack>
            {rememberBox}
            <FormControlLabel
              sx={{ ml: 3, mr: 0, alignItems: 'flex-start' }}
              control={
                <Checkbox
                  size="small"
                  checked={remember && replace}
                  disabled={busy || !remember}
                  onChange={(e) => setReplace(e.target.checked)}
                  sx={{ pt: 0.25 }}
                />
              }
              label={
                <Typography variant="body2" color={remember ? 'text.primary' : 'text.disabled'} sx={{ pt: 0.5 }}>
                  {replaces.length === 1
                    ? `Replace its older entry (${lastSeenText(replaces[0].lastSeenAt, Date.now()).toLowerCase()})`
                    : `Replace its ${replaces.length} older entries`}
                </Typography>
              }
            />
            <Stack direction="row" spacing={1} justifyContent="flex-end" sx={{ mt: 0.5 }}>
              {buttons}
            </Stack>
          </Stack>
        );
      })()}
    </Panel>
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
      body: 'The hub restarts. Connected devices and plugins are disconnected for a moment; plugins reconnect automatically.',
      confirmLabel: 'Switch',
      action: () => hubApi.selectInterface(name),
    });
  };

  return (
    <Panel
      label="Pair a device"
      action={
        <Button size="small" disabled={busy} onClick={() => run(hubApi.renewQr)}>
          Renew QR code
        </Button>
      }
    >
      <Box sx={{ display: 'flex', gap: 2, alignItems: 'stretch' }}>
        <Box
          sx={{
            position: 'relative',
            flexShrink: 0,
            bgcolor: '#fff',
            borderRadius: 1,
            p: 1,
            lineHeight: 0,
            alignSelf: 'flex-start',
          }}
        >
          <img
            src={qrSrc}
            alt="QR code for pairing a device"
            width={QR_SIZE}
            height={QR_SIZE}
            style={{ opacity: status.pairTokenUsed ? 0.12 : 1 }}
          />
          {status.pairTokenUsed && (
            <Stack
              sx={{ position: 'absolute', inset: 0, color: zeroTheme.palette.background.paper, p: 1.5 }}
              alignItems="center"
              justifyContent="center"
              spacing={1}
            >
              <Typography align="center" variant="body2" fontWeight={600}>
                This QR code has been used
              </Typography>
              <Button variant="contained" size="small" disabled={busy} onClick={() => run(hubApi.renewQr)}>
                Renew QR code
              </Button>
            </Stack>
          )}
        </Box>
        <Stack spacing={1.5} sx={{ flex: 1, minWidth: 0 }} justifyContent="space-between">
          <Typography variant="body2" color="text.secondary">
            Scan with the camera of a phone or tablet on the same Wi-Fi. Each QR code pairs one device.
          </Typography>
          <Box title="For a JmRemote page added to the Home Screen, which cannot scan QR codes">
            <Typography variant="caption" color="text.secondary" component="div">
              Or enter this code on the device
            </Typography>
            <Typography
              sx={{
                ...mono,
                fontSize: '1.2rem',
                letterSpacing: 2,
                lineHeight: 1.3,
                color: status.pairTokenUsed ? 'text.disabled' : 'text.primary',
                textDecoration: status.pairTokenUsed ? 'line-through' : 'none',
              }}
            >
              {status.pairCode}
            </Typography>
          </Box>
          <Stack spacing={1}>
            <Stack
              direction="row"
              spacing={1}
              alignItems="center"
              sx={{ minWidth: 0 }}
              title={`Listening on ${status.lanUrl}`}
            >
              <Box sx={{ width: 8, height: 8, flexShrink: 0, borderRadius: '50%', bgcolor: 'success.main' }} />
              <Typography variant="caption" noWrap sx={mono}>
                {status.lanUrl.replace('http://', '')}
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
              sx={{ '& .MuiSelect-select': { fontSize: '0.8rem' } }}
            >
              <MenuItem value={AUTO_INTERFACE}>Automatic ({status.lanInterface.name})</MenuItem>
              {view.interfaces.map((i) => (
                <MenuItem key={i.name} value={i.name}>
                  {i.name} — {i.ip}
                </MenuItem>
              ))}
            </TextField>
          </Stack>
        </Stack>
      </Box>
    </Panel>
  );
}

/** "Seen today", "Seen yesterday", "Seen 3 days ago". */
export function lastSeenText(lastSeenAt: number, nowMs: number): string {
  const days = Math.floor(Math.max(0, nowMs / 1000 - lastSeenAt) / 86_400);
  if (days === 0) return 'Seen today';
  if (days === 1) return 'Seen yesterday';
  return `Seen ${days} days ago`;
}

interface DeviceRow {
  key: string;
  name: string;
  detail: string;
  connected: boolean;
  /** Remembered: Forget; otherwise: Disconnect (its session). */
  deviceId: string | null;
  clientId: string | null;
}

/** Remembered devices first (with their live state), then sessions of devices not remembered. */
function deviceRows(status: AdminStatus, nowMs: number): DeviceRow[] {
  const remembered: DeviceRow[] = status.rememberedDevices.map((d) => ({
    key: d.deviceId,
    name: d.name,
    detail: `Remembered · ${d.connected && d.peerIp ? d.peerIp : lastSeenText(d.lastSeenAt, nowMs)}`,
    connected: d.connected,
    deviceId: d.deviceId,
    clientId: null,
  }));
  const others: DeviceRow[] = status.connectedClients
    .filter((c) => !c.deviceId)
    .map((c) => ({
      key: c.clientId,
      name: c.deviceName,
      detail: c.peerIp,
      connected: c.connected,
      deviceId: null,
      clientId: c.clientId,
    }));
  return [...remembered, ...others];
}

function DevicesPanel({ status, onConfirm }: { status: AdminStatus; onConfirm: (c: PendingConfirm) => void }) {
  const busy = useAdminStore((s) => s.busy);
  const run = useAdminStore((s) => s.run);
  const rows = deviceRows(status, Date.now());
  const sessions = status.connectedClients.length;
  return (
    <Panel
      label={rows.length > 0 ? `Devices (${rows.length})` : 'Devices'}
      // Two columns: fills the space between pairing and the notes; the list scrolls inside.
      sx={{ display: 'flex', flexDirection: 'column', [TWO_COLUMNS]: { flex: 1, minHeight: 120 } }}
      action={
        sessions > 0 && (
          <Button
            size="small"
            color="error"
            disabled={busy}
            onClick={() =>
              onConfirm({
                title: 'Disconnect all devices?',
                body: 'Every device is disconnected now. Devices that are not remembered need a new QR code; remembered devices connect again when their page is reopened.',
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
      {rows.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          No devices yet. Scan the QR code to pair one.
        </Typography>
      ) : (
        <Stack spacing={0.5} sx={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
          {rows.map((r) => (
            <Stack key={r.key} direction="row" alignItems="center" spacing={1} sx={{ flexShrink: 0 }}>
              <Stack direction="row" spacing={1} alignItems="baseline" sx={{ flex: 1, minWidth: 0 }}>
                <Typography variant="body2" noWrap sx={{ flexShrink: 0, maxWidth: '60%' }}>
                  {r.name}
                </Typography>
                <Typography
                  variant="caption"
                  color="text.secondary"
                  noWrap
                  sx={{ minWidth: 0 }}
                  title={r.deviceId ? 'Reconnects without the QR code' : undefined}
                >
                  {r.detail}
                </Typography>
              </Stack>
              <Chip
                size="small"
                variant="outlined"
                color={r.connected ? 'success' : 'default'}
                label={r.connected ? 'Online' : 'Offline'}
              />
              {r.deviceId ? (
                <Button
                  size="small"
                  color="error"
                  disabled={busy}
                  onClick={() => {
                    const deviceId = r.deviceId as string;
                    onConfirm({
                      title: `Forget ${r.name}?`,
                      body: 'It is disconnected now and needs the QR code to connect again.',
                      confirmLabel: 'Forget',
                      action: () => hubApi.forget(deviceId),
                    });
                  }}
                >
                  Forget
                </Button>
              ) : (
                <Button
                  size="small"
                  color="error"
                  disabled={busy || !r.clientId}
                  onClick={() => r.clientId && run(() => hubApi.disconnect(r.clientId as string))}
                >
                  Disconnect
                </Button>
              )}
            </Stack>
          ))}
        </Stack>
      )}
    </Panel>
  );
}

function PluginsPanel({ status }: { status: AdminStatus }) {
  const instances = status.instances;
  const reorderPlugins = useAdminStore((s) => s.reorderPlugins);
  const ids = instances.map((i) => i.instanceId);

  // As in the phone's list: the whole row is the drag handle. The mouse moves a few pixels before
  // a drag starts; a touch screen holds briefly, so a swipe still scrolls; the keyboard picks a
  // row up from its ≡ handle with Space. Every phone follows the new order.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    void reorderPlugins(moveId(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))));
  };

  return (
    <Panel
      label={instances.length > 0 ? `Plugins (${instances.length})` : 'Plugins'}
      sx={{ display: 'flex', flexDirection: 'column', minHeight: 0, [TWO_COLUMNS]: { height: '100%' } }}
    >
      {instances.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          Open a JmRemote-enabled plugin in your DAW. It connects by itself while the hub is running.
        </Typography>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          modifiers={[restrictToVerticalAxis]}
          onDragEnd={handleDragEnd}
        >
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            <Stack spacing={0.5} sx={{ flex: 1, minHeight: 0, overflowY: 'auto', mx: -1 }}>
              {instances.map((i) => (
                <PluginRow key={i.instanceId} inst={i} />
              ))}
            </Stack>
          </SortableContext>
        </DndContext>
      )}
    </Panel>
  );
}

/** One plugin in the Plugins panel; drag it (or its ≡ handle) to change the order. */
function PluginRow({ inst: i }: { inst: PublicInstanceInfo }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } =
    useSortable({ id: i.instanceId });
  const track = i.nickname || i.trackName;
  return (
    <Stack
      ref={setNodeRef}
      {...listeners}
      direction="row"
      alignItems="center"
      spacing={1.25}
      sx={{
        px: 1,
        py: 0.75,
        borderRadius: 1,
        bgcolor: isDragging ? 'rgba(255, 255, 255, 0.08)' : 'rgba(255, 255, 255, 0.03)',
        position: 'relative',
        zIndex: isDragging ? 1 : 'auto',
        transform: CSS.Translate.toString(transform),
        transition,
        cursor: isDragging ? 'grabbing' : 'grab',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        touchAction: 'manipulation',
        outline: isDragging ? '1px solid' : 'none',
        outlineColor: 'primary.main',
        boxShadow: isDragging ? 6 : 'none',
      }}
    >
      <Box sx={{ width: 10, display: 'flex', justifyContent: 'center', flexShrink: 0 }}>
        <TrackColorMark color={i.trackColor} />
      </Box>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant="body2" noWrap fontWeight={600}>
          {i.pluginName}
        </Typography>
        <Typography
          variant="caption"
          color="text.secondary"
          noWrap
          component="div"
          sx={track ? undefined : { fontStyle: 'italic' }}
        >
          {track || 'No Track Name'}
        </Typography>
      </Box>
      {i.format && <Chip size="small" variant="outlined" label={i.format} />}
      <Typography variant="caption" color="text.secondary" sx={{ ...mono, minWidth: 24, textAlign: 'right' }}>
        #{i.instanceShortId}
      </Typography>
      <Box
        ref={setActivatorNodeRef}
        {...attributes}
        aria-label={`Reorder ${i.pluginName}`}
        title="Drag to reorder"
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: 24,
          height: 28,
          flexShrink: 0,
          color: 'text.secondary',
          borderRadius: 1,
          '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main' },
        }}
      >
        <DragHandleIcon size={18} />
      </Box>
    </Stack>
  );
}

/** User-facing explanation of docs/03-security.md §3 (English version), kept short. */
function NoticePanel({ platform }: { platform: HostPlatform }) {
  return (
    <Panel label="About the connection" sx={{ pb: 1.25 }}>
      <Stack spacing={0.5}>
        <Typography variant="caption" color="text.secondary" component="p" sx={{ lineHeight: 1.5 }}>
          Local connection without HTTPS, so browsers show "Not secure". Nothing goes to the internet and no
          audio is sent; use it only on a private Wi-Fi you trust.
        </Typography>
        {platform === 'windows' && (
          <Typography variant="caption" color="text.secondary" component="p" sx={{ lineHeight: 1.5 }}>
            Windows Firewall: allow private networks only. On a Public Wi-Fi, devices may not connect.
          </Typography>
        )}
        {platform === 'macos' && (
          <Typography variant="caption" color="text.secondary" component="p" sx={{ lineHeight: 1.5 }}>
            On first launch, allow local network access so that devices can connect.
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
