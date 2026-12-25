// Bridge between the hub's PC-side management window (Tauri) and the Rust app.
//
// The shapes mirror `HubView` in hub/apps/hub-tauri/src/main.rs and `AdminStatus` in
// hub/crates/hub-core/src/admin.rs. They are not part of the phone protocol (protocol/), so they
// are written by hand here; keep the three in step.

import { invoke } from '@tauri-apps/api/core';
import type { PublicInstanceInfo } from '../protocol/generated/messages';

export interface LanInterface {
  name: string;
  ip: string;
  netmask: string;
}

export interface PendingApproval {
  requestId: string;
  approvalCode: string;
  deviceName: string;
  peerIp: string;
  /** The phone sent a key, so approving can remember it (reconnects without the QR code). */
  canRemember: boolean;
  /**
   * Remembered entries that look like this phone before its storage was cleared (same name and
   * address, offline, another key). Approving with `replace` forgets them.
   */
  replaces: ReplaceCandidate[];
}

export interface ReplaceCandidate {
  deviceId: string;
  name: string;
  /** Unix seconds. */
  lastSeenAt: number;
}

export interface ConnectedClient {
  clientId: string;
  deviceName: string;
  peerIp: string;
  /** false = paired but currently offline (the phone can reconnect with its session). */
  connected: boolean;
  /** Set when this session belongs to a remembered device. */
  deviceId: string | null;
}

/** A device that reconnects without the QR code (public key only; most recent first). */
export interface RememberedDevice {
  deviceId: string;
  name: string;
  /** Unix seconds of its last pairing or reconnect. */
  lastSeenAt: number;
  connected: boolean;
  peerIp: string | null;
}

export interface AdminStatus {
  hubId: string;
  hubVersion: string;
  lanInterface: LanInterface;
  lanUrl: string;
  qrUrl: string;
  qrSvg: string;
  /** The QR's one-time token was used or expired: renew it before pairing another phone. */
  pairTokenUsed: boolean;
  /** The same pairing as a code to type in (`4F7K-9QX2`), for Home Screen apps that cannot scan. */
  pairCode: string;
  pendingApprovals: PendingApproval[];
  connectedClients: ConnectedClient[];
  rememberedDevices: RememberedDevice[];
  instances: PublicInstanceInfo[];
}

/**
 * Whether the OS starts the hub when the user logs in, read from the OS each time (`LoginStart`
 * in hub/apps/hub-tauri/src/login_start.rs). `blocked`: the hub asked for it, but the user has it
 * turned off in the OS, or has not allowed it yet; only they can change that, on the OS's page.
 */
export type LoginStart = 'off' | 'on' | 'blocked' | 'unsupported';

export type HostPlatform = 'windows' | 'macos' | 'linux' | string;

export interface HubView {
  running: boolean;
  /** Why the hub is not running (e.g. another hub is already running). */
  error: string | null;
  status: AdminStatus | null;
  interfaces: LanInterface[];
  /** Interface name the user picked; null = automatic. */
  preferredInterface: string | null;
  loginStart: LoginStart;
  platform: HostPlatform;
}

/** Tauri event emitted by the app whenever approvals, devices or plugins change. */
export const HUB_CHANGED_EVENT = 'hub-changed';

export const hubApi = {
  view: () => invoke<HubView>('hub_view'),
  approve: (requestId: string, remember: boolean, replace: boolean) =>
    invoke<void>('approve_device', { requestId, remember, replace }),
  reject: (requestId: string) => invoke<void>('reject_device', { requestId }),
  disconnect: (clientId: string) => invoke<void>('disconnect_device', { clientId }),
  disconnectAll: () => invoke<void>('disconnect_all_devices'),
  forget: (deviceId: string) => invoke<void>('forget_device', { deviceId }),
  /** The plugins in this order (a drag in the Plugins panel): saved, and every phone follows. */
  reorderPlugins: (instanceIds: string[]) => invoke<void>('reorder_plugins', { instanceIds }),
  renewQr: () => invoke<void>('renew_qr'),
  selectInterface: (name: string | null) => invoke<void>('select_interface', { name }),
  retryStart: () => invoke<void>('retry_start'),
  setLoginStart: (enabled: boolean) => invoke<void>('set_login_start', { enabled }),
  /** The OS's own list of startup apps, for `loginStart: 'blocked'`. */
  openLoginSettings: () => invoke<void>('open_login_settings'),
  quit: () => invoke<void>('quit_hub'),
  /** A https page in the system browser (licence dialog links). */
  openExternal: (url: string) => invoke<void>('open_external', { url }),
};
