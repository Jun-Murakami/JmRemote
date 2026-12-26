// Browser preview of the hub management window (bun run dev:admin-preview).
//
// vite.admin-preview.config.ts aliases `@tauri-apps/api/core` and `@tauri-apps/api/event` to
// this module, so the real AdminApp runs in a normal browser against sample data. Commands
// change the sample state, so buttons can be tried. Never used in the app build.

import type { HubView, LoginStart, PendingApproval } from '../hubApi';

type Listener = () => void;
const listeners = new Set<Listener>();

/** A QR-looking SVG (not scannable) so the layout matches the real one. */
function fakeQr(seed: number): string {
  const n = 29;
  let cells = '';
  for (let y = 0; y < n; y += 1) {
    for (let x = 0; x < n; x += 1) {
      const fx = x < 7 ? x : x - (n - 7);
      const fy = y < 7 ? y : y - (n - 7);
      const finder = (x < 7 || x >= n - 7) && (y < 7 || y >= n - 7) && !(x >= n - 7 && y >= n - 7);
      const on = finder
        ? fx === 0 || fx === 6 || fy === 0 || fy === 6 || (fx >= 2 && fx <= 4 && fy >= 2 && fy <= 4)
        : ((x * 31 + y * 17 + seed) * 2654435761) % 7 < 3;
      if (on) cells += `<rect x="${x}" y="${y}" width="1" height="1"/>`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 ${n + 2} ${n + 2}"><rect x="-1" y="-1" width="${n + 2}" height="${n + 2}" fill="#fff"/><g fill="#000">${cells}</g></svg>`;
}

let qrSeed = 1;
let pending: PendingApproval[] = [
  {
    requestId: 'req-1',
    approvalCode: '482-915',
    deviceName: 'iPhone (Safari)',
    peerIp: '192.168.11.24',
    canRemember: true,
    replaces: [
      {
        deviceId: 'dev-fedcba9876543210fedcba9876543210',
        name: 'iPhone (Safari)',
        lastSeenAt: Math.floor(Date.now() / 1000) - 3 * 86_400,
      },
    ],
  },
];

const params = new URLSearchParams(window.location.search);
/** The user has the hub turned off in the OS: ticking the box does not change that. */
let blockedByOs = params.get('login') === 'blocked';

const view: HubView = {
  running: true,
  error: null,
  preferredInterface: null,
  // ?login=blocked, ?login=unsupported and ?os=macos show the other states of "Start at login".
  loginStart: (params.get('login') as LoginStart | null) ?? 'off',
  platform: params.get('os') ?? 'windows',
  interfaces: [
    { name: 'Ethernet 4', ip: '192.168.11.3', netmask: '255.255.255.0' },
    { name: 'VMware Network Adapter VMnet8', ip: '192.168.60.1', netmask: '255.255.255.0' },
  ],
  status: {
    hubId: '902dcb3f-200e-4c44-8395-04710752521f',
    hubVersion: '1.0.0',
    lanInterface: { name: 'Ethernet 4', ip: '192.168.11.3', netmask: '255.255.255.0' },
    lanUrl: 'http://192.168.11.3:8765',
    qrUrl: 'http://192.168.11.3:8765/#v=1&pair=…&hub=…',
    qrSvg: fakeQr(qrSeed),
    pairTokenUsed: true,
    pairCode: '4F7K-9QX2',
    pendingApprovals: pending,
    connectedClients: [
      {
        clientId: 'client-1',
        deviceName: 'iPad (Safari)',
        peerIp: '192.168.11.31',
        connected: true,
        deviceId: 'dev-0123456789abcdef0123456789abcdef',
      },
      { clientId: 'client-2', deviceName: 'Android (Chrome)', peerIp: '192.168.11.40', connected: false, deviceId: null },
    ],
    rememberedDevices: [
      {
        deviceId: 'dev-0123456789abcdef0123456789abcdef',
        name: 'iPad (Safari)',
        lastSeenAt: Math.floor(Date.now() / 1000),
        connected: true,
        peerIp: '192.168.11.31',
      },
      {
        deviceId: 'dev-fedcba9876543210fedcba9876543210',
        name: 'iPhone (Safari)',
        lastSeenAt: Math.floor(Date.now() / 1000) - 3 * 86_400,
        connected: false,
        peerIp: null,
      },
    ],
    instances: [
      {
        instanceId: 'a',
        instanceShortId: 1,
        pluginType: 'mixcompare',
        pluginName: 'MixCompare',
        trackName: 'Master',
        trackColor: '#3e63dd',
        nickname: 'Master Ref',
        format: 'VST3',
        schemaHash: 'mc',
      },
      {
        instanceId: 'b',
        instanceShortId: 2,
        pluginType: 'zeroeq',
        pluginName: 'ZeroEQ',
        trackName: 'Vocal',
        trackColor: '#e5484d',
        nickname: '',
        format: 'CLAP',
        schemaHash: 'zeq',
      },
      {
        instanceId: 'c',
        instanceShortId: 3,
        pluginType: 'zerocomp',
        pluginName: 'ZeroComp',
        trackName: 'Drum Bus',
        trackColor: '#30a46c',
        nickname: '',
        format: 'VST3',
        schemaHash: 'zc',
      },
      {
        instanceId: 'd',
        instanceShortId: 4,
        pluginType: 'zerolimit',
        pluginName: 'ZeroLimit',
        trackName: 'Stereo Out (Mastering Chain, long track name)',
        trackColor: '#ffb224',
        nickname: '',
        format: 'VST3',
        schemaHash: 'zl',
      },
      {
        instanceId: 'e',
        instanceShortId: 5,
        pluginType: 'mixcompare',
        pluginName: 'MixCompare',
        trackName: '',
        nickname: '',
        format: 'AU',
        schemaHash: 'mc',
      },
      {
        instanceId: 'f',
        instanceShortId: 6,
        pluginType: 'synth80',
        pluginName: 'Synth-80',
        trackName: 'Pad',
        trackColor: '#8e4ec6',
        presetName: 'Soft Pad',
        nickname: '',
        format: 'CLAP',
        schemaHash: 's80',
      },
    ],
  },
};

function changed() {
  if (view.status) view.status.pendingApprovals = pending;
  for (const l of listeners) l();
}

const commands: Record<string, (args: Record<string, unknown>) => unknown> = {
  hub_view: () => structuredClone(view),
  approve_device: ({ requestId, remember, replace }) => {
    const p = pending.find((x) => x.requestId === requestId);
    pending = pending.filter((x) => x.requestId !== requestId);
    if (p && view.status && replace) {
      const gone = new Set(p.replaces.map((r) => r.deviceId));
      view.status.rememberedDevices = view.status.rememberedDevices.filter((d) => !gone.has(d.deviceId));
    }
    if (p && view.status) {
      const deviceId = remember ? `dev-${Date.now().toString(16).padStart(32, '0')}` : null;
      view.status.connectedClients.push({
        clientId: `client-${Date.now()}`,
        deviceName: p.deviceName,
        peerIp: p.peerIp,
        connected: true,
        deviceId,
      });
      if (deviceId) {
        view.status.rememberedDevices.unshift({
          deviceId,
          name: p.deviceName,
          lastSeenAt: Math.floor(Date.now() / 1000),
          connected: true,
          peerIp: p.peerIp,
        });
      }
    }
  },
  forget_device: ({ deviceId }) => {
    if (view.status) {
      view.status.rememberedDevices = view.status.rememberedDevices.filter((d) => d.deviceId !== deviceId);
      view.status.connectedClients = view.status.connectedClients.filter((c) => c.deviceId !== deviceId);
    }
  },
  reject_device: ({ requestId }) => {
    if (requestId === 'req-1' && pending.length === 0) throw 'This request has expired or was already handled.';
    pending = pending.filter((x) => x.requestId !== requestId);
  },
  disconnect_device: ({ clientId }) => {
    if (view.status) view.status.connectedClients = view.status.connectedClients.filter((c) => c.clientId !== clientId);
  },
  disconnect_all_devices: () => {
    if (view.status) view.status.connectedClients = [];
  },
  reorder_plugins: ({ instanceIds }) => {
    if (!view.status) return;
    const byId = new Map(view.status.instances.map((i) => [i.instanceId, i]));
    const ordered = (instanceIds as string[]).flatMap((id) => byId.get(id) ?? []);
    const rest = view.status.instances.filter((i) => !(instanceIds as string[]).includes(i.instanceId));
    view.status.instances = [...ordered, ...rest];
  },
  renew_qr: () => {
    if (view.status) {
      qrSeed += 1;
      view.status.qrSvg = fakeQr(qrSeed);
      view.status.pairTokenUsed = false;
      view.status.pairCode = ['4F7K-9QX2', 'H3M8-ZQ2T', 'W9KD-7PX4'][qrSeed % 3];
    }
  },
  select_interface: ({ name }) => {
    view.preferredInterface = (name as string | null) ?? null;
  },
  retry_start: () => undefined,
  set_login_start: ({ enabled }) => {
    view.loginStart = !enabled ? 'off' : blockedByOs ? 'blocked' : 'on';
  },
  // Stands for the user allowing the hub on the OS's page.
  open_login_settings: () => {
    blockedByOs = false;
    view.loginStart = 'on';
  },
  open_external: ({ url }) => {
    window.open(url as string, '_blank', 'noopener');
  },
  quit_hub: () => {
    view.running = false;
    view.status = null;
    view.error = 'The hub is not running. (Preview: reload the page to start over.)';
  },
};

export async function invoke<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  const handler = commands[cmd];
  if (!handler) throw new Error(`preview: unknown command ${cmd}`);
  const result = handler(args);
  changed();
  return result as T;
}

export async function listen(_event: string, handler: Listener): Promise<() => void> {
  listeners.add(handler);
  return () => listeners.delete(handler);
}
