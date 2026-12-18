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
import { createTheme, ThemeProvider } from '@mui/material/styles';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { type ReactNode, useState } from 'react';
import { useAdminStore } from './adminStore';
import { type AdminStatus, type HostPlatform, hubApi, type HubView } from './hubApi';

const theme = createTheme({
  palette: {
    mode: 'dark',
    primary: { main: '#4fc3f7' },
    secondary: { main: '#ffab00' },
    background: { default: '#1a2024', paper: '#252c31' },
  },
  typography: {
    fontFamily: "'Jost', system-ui, -apple-system, sans-serif",
  },
});

const mono = { fontFamily: "'Red Hat Mono', ui-monospace, monospace" } as const;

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
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <Box sx={{ height: '100dvh', overflowY: 'auto', p: 2 }}>
        <Stack spacing={2}>
          <Header view={view} />
          {syncError && <Alert severity="error">ハブの状態を読めません: {syncError}</Alert>}
          {commandError && (
            <Alert severity="warning" onClose={() => useAdminStore.setState({ commandError: null })}>
              {commandError}
            </Alert>
          )}
          {view === null ? (
            <Typography color="text.secondary">ハブに接続しています…</Typography>
          ) : view.status === null ? (
            <NotRunning view={view} />
          ) : (
            <Running view={view} status={view.status} onConfirm={setConfirm} />
          )}
          {view !== null && (
            <Box sx={{ textAlign: 'center', pt: 1 }}>
              <Button
                color="inherit"
                size="small"
                onClick={() =>
                  setConfirm({
                    title: 'JmRemote Hub を終了しますか？',
                    body: 'スマホとプラグインの接続がすべて切れ、LAN の待ち受けを閉じます。',
                    confirmLabel: '終了',
                    action: hubApi.quit,
                  })
                }
              >
                ハブを終了
              </Button>
            </Box>
          )}
        </Stack>
      </Box>
      <ConfirmDialog confirm={confirm} onClose={() => setConfirm(null)} />
    </ThemeProvider>
  );
}

function Header({ view }: { view: HubView | null }) {
  const running = view?.status != null;
  return (
    <Stack direction="row" alignItems="center" justifyContent="space-between">
      <Box>
        <Typography variant="h6" fontWeight={700}>
          JmRemote Hub
        </Typography>
        {view?.status && (
          <Typography variant="caption" color="text.secondary" sx={mono}>
            v{view.status.hubVersion}
          </Typography>
        )}
      </Box>
      <Chip
        size="small"
        color={running ? 'success' : view?.error ? 'error' : 'default'}
        label={running ? '待ち受け中' : view?.error ? '停止中' : '起動中'}
      />
    </Stack>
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
          再試行
        </Button>
      }
    >
      {view.error ?? 'ハブが起動していません。'}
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
        <ApprovalCard key={p.requestId} {...p} />
      ))}
      <PairingCard view={view} status={status} onConfirm={onConfirm} />
      <DevicesCard status={status} onConfirm={onConfirm} />
      <PluginsCard status={status} />
      <NoticeCard platform={view.platform} />
    </>
  );
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1.5 }}>
        <Typography variant="subtitle1" fontWeight={700}>
          {title}
        </Typography>
        {action}
      </Stack>
      {children}
    </Paper>
  );
}

function ApprovalCard(p: { requestId: string; approvalCode: string; deviceName: string; peerIp: string }) {
  const busy = useAdminStore((s) => s.busy);
  const run = useAdminStore((s) => s.run);
  return (
    <Paper sx={{ p: 2, border: 2, borderColor: 'secondary.main' }}>
      <Typography variant="subtitle1" fontWeight={700} gutterBottom>
        接続の承認待ち
      </Typography>
      <Typography>{p.deviceName}</Typography>
      <Typography variant="body2" color="text.secondary" sx={mono}>
        {p.peerIp}
      </Typography>
      <Typography variant="h3" align="center" sx={{ ...mono, my: 2, letterSpacing: 4 }}>
        {p.approvalCode}
      </Typography>
      <Typography variant="body2" color="text.secondary" gutterBottom>
        スマホに表示されている照合コードと同じときだけ承認してください。
      </Typography>
      <Stack direction="row" spacing={1} justifyContent="flex-end">
        <Button disabled={busy} onClick={() => run(() => hubApi.reject(p.requestId))}>
          拒否
        </Button>
        <Button variant="contained" disabled={busy} onClick={() => run(() => hubApi.approve(p.requestId))}>
          承認
        </Button>
      </Stack>
    </Paper>
  );
}

const AUTO_INTERFACE = '__auto__';

function PairingCard({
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
      title: 'ネットワークを切り替えますか？',
      body: 'ハブを再起動します。接続中のスマホとプラグインはいったん切断されます（プラグインは自動で再接続します）。',
      confirmLabel: '切り替える',
      action: () => hubApi.selectInterface(name),
    });
  };

  return (
    <Section
      title="スマホで接続"
      action={
        <Button size="small" disabled={busy} onClick={() => run(hubApi.renewQr)}>
          QR を更新
        </Button>
      }
    >
      <Stack spacing={1.5} alignItems="center">
        <Box sx={{ position: 'relative', bgcolor: '#fff', borderRadius: 1, p: 1, lineHeight: 0 }}>
          <img
            src={qrSrc}
            alt="ペアリング用 QR コード"
            width={220}
            height={220}
            style={{ opacity: status.pairTokenUsed ? 0.15 : 1 }}
          />
          {status.pairTokenUsed && (
            <Stack
              sx={{ position: 'absolute', inset: 0, color: '#1a2024', p: 2 }}
              alignItems="center"
              justifyContent="center"
              spacing={1}
            >
              <Typography align="center" fontWeight={700} sx={{ lineHeight: 1.4 }}>
                この QR は使用済みです
              </Typography>
              <Button variant="contained" size="small" disabled={busy} onClick={() => run(hubApi.renewQr)}>
                QR を更新
              </Button>
            </Stack>
          )}
        </Box>
        <Typography variant="body2" color="text.secondary" align="center">
          スマホのカメラで読み取ると、ブラウザで操作画面が開きます。QR は 1 台につき 1 回使えます。
        </Typography>
        <Typography variant="body2" sx={mono}>
          {status.lanUrl}
        </Typography>
        <TextField
          select
          fullWidth
          size="small"
          label="使うネットワーク"
          value={selected}
          disabled={busy}
          onChange={(e) => changeInterface(e.target.value)}
        >
          <MenuItem value={AUTO_INTERFACE}>自動（{status.lanInterface.name}）</MenuItem>
          {view.interfaces.map((i) => (
            <MenuItem key={i.name} value={i.name}>
              {i.name} — {i.ip}
            </MenuItem>
          ))}
        </TextField>
      </Stack>
    </Section>
  );
}

function DevicesCard({ status, onConfirm }: { status: AdminStatus; onConfirm: (c: PendingConfirm) => void }) {
  const busy = useAdminStore((s) => s.busy);
  const run = useAdminStore((s) => s.run);
  const clients = status.connectedClients;
  return (
    <Section
      title="接続を許可したスマホ"
      action={
        clients.length > 0 && (
          <Button
            size="small"
            color="error"
            disabled={busy}
            onClick={() =>
              onConfirm({
                title: 'すべてのスマホを切断しますか？',
                body: 'もう一度使うには、それぞれのスマホで QR を読み取り直す必要があります。',
                confirmLabel: 'すべて切断',
                action: hubApi.disconnectAll,
              })
            }
          >
            すべて切断
          </Button>
        )
      }
    >
      {clients.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          まだありません。
        </Typography>
      ) : (
        <Stack spacing={1}>
          {clients.map((c) => (
            <Stack key={c.clientId} direction="row" alignItems="center" spacing={1}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography noWrap>{c.deviceName}</Typography>
                <Typography variant="caption" color="text.secondary" sx={mono}>
                  {c.peerIp}
                </Typography>
              </Box>
              <Chip
                size="small"
                color={c.connected ? 'success' : 'default'}
                label={c.connected ? '接続中' : 'オフライン'}
              />
              <Button size="small" color="error" disabled={busy} onClick={() => run(() => hubApi.disconnect(c.clientId))}>
                切断
              </Button>
            </Stack>
          ))}
        </Stack>
      )}
    </Section>
  );
}

function PluginsCard({ status }: { status: AdminStatus }) {
  const instances = status.instances;
  return (
    <Section title="接続中のプラグイン">
      {instances.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          プラグインの画面で「Remote」をオンにすると、ここに表示されます。
        </Typography>
      ) : (
        <Stack spacing={1}>
          {instances.map((i) => (
            <Stack key={i.instanceId} direction="row" alignItems="center" spacing={1}>
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography noWrap>{i.pluginName}</Typography>
                <Typography variant="caption" color="text.secondary" noWrap component="div">
                  {i.nickname || i.trackName || '（名前なし）'}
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
    </Section>
  );
}

/** User-facing explanation from docs/03-security.md §3. */
function NoticeCard({ platform }: { platform: HostPlatform }) {
  return (
    <Section title="通信について">
      <Stack spacing={1}>
        <Typography variant="body2" color="text.secondary">
          ローカル接続のため暗号化（HTTPS）を使っておらず、スマホのブラウザに「保護されていない通信」と表示されます。インターネットへの送信や音声データの送信は一切行いませんが、同じ
          Wi-Fi 内の他の端末から通信を見られる可能性があるため、信頼できるプライベート Wi-Fi（自宅・スタジオ）でのみご利用ください。
        </Typography>
        {platform === 'windows' && (
          <Typography variant="body2" color="text.secondary">
            初回起動時に Windows
            ファイアウォールの許可画面が出ます。「プライベートネットワーク」のみ許可してください（自宅の Wi-Fi が「パブリック」設定になっている場合は接続できないことがあります）。
          </Typography>
        )}
        {platform === 'macos' && (
          <Typography variant="body2" color="text.secondary">
            初回起動時に「着信ネットワーク接続」または「ローカルネットワーク」の許可ダイアログが表示されます。スマホと通信するために許可してください。
          </Typography>
        )}
      </Stack>
    </Section>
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
            <DialogContentText>{confirm.body}</DialogContentText>
          </DialogContent>
          <DialogActions>
            <Button onClick={onClose}>キャンセル</Button>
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
