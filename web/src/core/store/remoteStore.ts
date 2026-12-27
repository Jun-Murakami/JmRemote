// The phone's protocol client (docs/05 §3): one WebSocket to the hub's /client, the session
// (pairing, memory-only session token, heartbeat, reconnect), subscriptions, the parameter gesture
// path (begin → rAF-throttled set → end) with echo suppression and trailing reconciliation, and
// the binary meter feed. Product-independent: product views reach it only through ../hooks.ts and
// the core components, never directly.

import { create } from 'zustand';
import {
  type ClientToHubMessage,
  type CommandInvokePayload,
  type CommandRequest,
  type DecodedMeterFrame,
  decodeBinaryMeterFrame,
  type ErrorCode,
  encodeLevelMeterFrame,
  encodeSpectrumFrame,
  type HubToClientMessage,
  type InstanceSnapshot,
  isNewerSeq,
  isParamDescriptor,
  nextCommandId,
  type ParamDescriptor,
  PROTOCOL_VERSION,
  type PublicInstanceInfo,
  parseHubToClientMessage,
} from '../../protocol/types';
import type { DemoInstance } from '../demo/types';
import {
  clearStoredDevice,
  createDeviceKeyPair,
  type DeviceKeyPair,
  isHex32,
  loadStoredDevice,
  pairCommitmentOf,
  pairingCode,
  publicKeyOf,
  saveStoredDevice,
  signChallenge,
} from '../deviceAuth';
import { describeDevice } from '../homeScreen';
import { instanceLabel } from '../instanceLabel';
import { orderInstances } from '../instanceOrder';
import { forgetListScroll } from '../listScroll';
import { BYPASS_PARAM_ID } from '../params';
import { switchScreen } from '../screenTransition';
import { parseTextByReadout } from '../valueEntry';

export type ConnectionPhase =
  'idle' | 'connecting' | 'pending_approval' | 'connected' | 'reconnecting' | 'fatal_auth';

export interface MeterSink {
  latestLevels: Float32Array | null;
  latestSpectrum: Uint8Array | null;
  lastSeq: number | null;
  shortId: number | null;
  /**
   * Called with every accepted level frame as it arrives (not once per animation frame), for
   * views that must not miss a frame, such as a scrolling waveform fed slice by slice.
   */
  frameListeners: Set<(levels: Float32Array) => void>;
}

// High-frequency meter buffer kept outside React state to avoid 30-60Hz re-renders.
export const meterSink: MeterSink = {
  latestLevels: null,
  latestSpectrum: null,
  lastSeq: null,
  shortId: null,
  frameListeners: new Set(),
};

interface RemoteStoreState {
  /** The connection to the hub. Goes on behind Demo Mode (see enterDemoMode). */
  phase: ConnectionPhase;
  /** Demo Mode: the instances below are simulated, and nothing done to them goes to the hub. */
  demo: boolean;
  approvalCode: string | null;
  errorMessage: string | null;
  clientId: string | null;
  instances: PublicInstanceInfo[];
  activeInstanceId: string | null;
  /**
   * The open instance as last listed by the hub. Kept after the instance disappears from
   * `instances.list` (activeInstanceMissing), so its product view stays up with the controls locked.
   */
  activeInstance: PublicInstanceInfo | null;
  activeInstanceMissing: boolean;
  /** The open instance was opened from its preset name: its view starts in the preset browser. */
  startInPresets: boolean;
  /**
   * Why the phone went back to the list by itself; the list says so (until dismissed or another
   * plugin is opened).
   */
  listNotice: ListNotice | null;
  snapshot: InstanceSnapshot | null;
  params: Record<string, ParamDescriptor>;

  connectWithPairToken: (pairToken: string, hubId?: string) => void;
  /** Pairs with the code typed in from the hub window (normalized, see core/pairCode.ts). */
  connectWithPairCode: (pairCode: string) => void;
  /**
   * On a page opened without a QR link: connects as the remembered device of this page's hub, if
   * there is one (no QR code, no PC approval). Returns whether it started.
   */
  resumeRememberedDevice: () => boolean;
  /** The QR link carried a pair parameter that is not a valid token: show an error, send nothing. */
  reportInvalidPairLink: () => void;
  /**
   * Lists simulated instances instead of a hub's. A connection being made goes on: once it is
   * established, Demo Mode ends by itself and the list shows the hub's plugins (listNotice).
   * `untilExit`: started while connected (from the empty list), it only ends with exitDemoMode,
   * whatever the connection and the hub's plugins do meanwhile.
   */
  enterDemoMode: (instances: readonly DemoInstance[], options?: { untilExit?: boolean }) => void;
  /** Back to where the connection stands (connected: the hub's plugins as they are now). */
  exitDemoMode: () => void;
  /** Opens a plugin; `presets`: a synth starts in its preset browser instead of the editor. */
  selectInstance: (instanceId: string, options?: { presets?: boolean }) => void;
  leaveInstance: () => void;
  dismissListNotice: () => void;
  beginParam: (paramId: string) => void;
  setParam: (paramId: string, normValue: number) => void;
  endParam: (paramId: string) => void;
  flushAllGestures: () => void;
  /**
   * Bypasses a listed plugin or puts it back (its BYPASS parameter, as one whole gesture); it need
   * not be open. Ignored for a plugin whose `bypassed` is not listed.
   */
  setBypassed: (instanceId: string, bypassed: boolean) => void;
  /** Sends `command.invoke` to `instanceId` (default: the active instance). */
  invokeCommand: (request: CommandRequest, instanceId?: string) => void;
  /**
   * Sends `command.invoke` and waits for its `command.result` (at most 5 s). Never rejects: a lost
   * connection, a timeout or no instance come back as `ok: false`. Demo Mode answers
   * `param.parseText` from the demo's readouts and runs other commands like invokeCommand.
   */
  requestCommand: (request: CommandRequest, instanceId?: string) => Promise<CommandOutcome>;
  /**
   * Puts the instance list in this order (the ids after a drag). Shown at once; the hub keeps the
   * order and sends every phone the reordered list (Demo Mode: this phone only).
   */
  reorderInstances: (instanceIds: readonly string[]) => void;
}

// Module-scoped non-React runtime state. The sessionToken stays in memory only (OQ-06); a
// remembered device keeps an Ed25519 key in localStorage instead and signs each connection's
// challenge, so no reusable secret crosses the network (docs/03).
let ws: WebSocket | null = null;
let memorySessionToken: string | null = null;
/** What the next socket's auth.hello does once the hub's auth.challenge arrives. */
type ConnectIntent =
  { kind: 'pair'; pairToken?: string; pairCode?: string; hubId?: string } | { kind: 'reconnect' };
let connectIntent: ConnectIntent = { kind: 'reconnect' };
/** The key sent with a pairing, and the hub's commitment to the nonce the code is made from. */
let pendingPair: { keyPair: DeviceKeyPair; commitment: string } | null = null;
/** This socket authenticated (or is authenticating) as the remembered device. */
let usingRememberedDevice = false;
let reconnectTimer: number | null = null;
let reconnectBackoffMs = 500;
let pingTimer: number | null = null;
let pongTimeoutTimer: number | null = null;
let demoTimer: number | null = null;

export type ListNotice =
  /** The open plugin was closed in the DAW. */
  | {
      kind: 'closed';
      pluginName: string;
      track: string;
      /** True when `track` is the "(No Track Name #n)" placeholder. */
      placeholder: boolean;
    }
  /** The hub answered during Demo Mode. */
  | { kind: 'connected' };

/**
 * When the open instance leaves the hub's list, the phone waits this long before going back to
 * the plugin list (the controls are locked meanwhile), so an instance that is listed again at once
 * keeps its screen.
 */
export const CLOSED_GRACE_MS = 800;
/**
 * Right after the phone (re)connects, the plugins may still be reconnecting to a restarted hub:
 * a missing instance gets until this long after the connection before the phone leaves it.
 */
export const RECONNECT_GRACE_MS = 6000;
let closedTimer: number | null = null;
let connectedAtMs = 0;

function cancelClosedCheck() {
  if (closedTimer !== null) {
    window.clearTimeout(closedTimer);
    closedTimer = null;
  }
}

/** The open instance is missing: go back to the list after the grace, if it stays missing. */
function scheduleClosedCheck() {
  if (closedTimer !== null) return;
  const delay = Math.max(CLOSED_GRACE_MS, connectedAtMs + RECONNECT_GRACE_MS - Date.now());
  closedTimer = window.setTimeout(() => {
    closedTimer = null;
    const st = useRemoteStore.getState();
    if (st.phase !== 'connected' || !st.activeInstanceId || !st.activeInstanceMissing) return;
    const info = st.activeInstance;
    switchScreen('back', () => {
      st.leaveInstance();
      if (info) {
        const label = instanceLabel(info);
        useRemoteStore.setState({
          listNotice: {
            kind: 'closed',
            pluginName: label.pluginName,
            track: label.track,
            placeholder: label.placeholder,
          },
        });
      }
    });
  }, delay);
}
let demoSeq = 0;
let demoInstances: readonly DemoInstance[] = [];
/** Demo Mode goes on when the hub answers (enterDemoMode's `untilExit`). */
let demoUntilExit = false;
/** The hub's latest list: what a connected phone shows again after Demo Mode. */
let hubInstances: PublicInstanceInfo[] = [];
/** The simulated instance that is open in Demo Mode (null on the instance list). */
let activeDemo: DemoInstance | null = null;

/** What a command came back with (requestCommand). */
export interface CommandOutcome {
  ok: boolean;
  data?: Record<string, unknown>;
  /** The result's error code, or DISCONNECTED / TIMEOUT / NO_INSTANCE from this phone. */
  error?: string;
}

const COMMAND_RESULT_TIMEOUT_MS = 5000;
/** command.invoke ids waiting for their command.result (requestCommand). */
const pendingResults = new Map<
  string,
  { resolve: (outcome: CommandOutcome) => void; timer: number }
>();

function settleCommand(id: string, outcome: CommandOutcome) {
  const pending = pendingResults.get(id);
  if (!pending) return;
  pendingResults.delete(id);
  window.clearTimeout(pending.timer);
  pending.resolve(outcome);
}

/** The connection is gone: nothing will answer the commands still waiting. */
function failPendingCommands() {
  for (const id of [...pendingResults.keys()])
    settleCommand(id, { ok: false, error: 'DISCONNECTED' });
}

/** Demo Mode's `param.parseText`: read the text from the demo's own readouts. */
function demoParseText(demo: DemoInstance, paramId: string, text: string): CommandOutcome {
  const param = useRemoteStore.getState().params[paramId];
  if (!param) return { ok: false, error: 'INVALID_PAYLOAD' };
  const value = parseTextByReadout(text, (norm) => demo.formatDisplayText(paramId, norm));
  return value === null ? { ok: false, error: 'INVALID_PAYLOAD' } : { ok: true, data: { value } };
}

const activeGestures = new Set<string>();
const suppressEchoUntil = new Map<string, number>();
const pendingReconcile = new Map<string, { value: number; displayText?: string; timer: number }>();
const rafPendingSets = new Map<string, number>();
let rafHandle: number | null = null;

function clearTimers() {
  failPendingCommands();
  if (reconnectTimer !== null) {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (pingTimer !== null) {
    window.clearInterval(pingTimer);
    pingTimer = null;
  }
  if (pongTimeoutTimer !== null) {
    window.clearTimeout(pongTimeoutTimer);
    pongTimeoutTimer = null;
  }
}

/** Stops the simulated instances; returns the state without them. */
function endDemo() {
  if (demoTimer !== null) {
    window.clearInterval(demoTimer);
    demoTimer = null;
  }
  demoInstances = [];
  demoUntilExit = false;
  activeDemo = null;
  activeGestures.clear();
  resetMeterSink();
  forgetListScroll();
  return {
    demo: false,
    instances: [],
    activeInstanceId: null,
    activeInstance: null,
    activeInstanceMissing: false,
    snapshot: null,
    params: {},
  };
}

/** What the user does goes to the hub: connected, and not to Demo Mode's simulated instances. */
function isLive(st: Pick<RemoteStoreState, 'phase' | 'demo'>): boolean {
  return st.phase === 'connected' && !st.demo;
}

/** Sends one /client message. Typed as ClientToHubMessage: only schema-shaped messages compile. */
function sendJson(msg: ClientToHubMessage) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function flushRafParamSets(instanceId: string) {
  if (rafHandle !== null) {
    window.cancelAnimationFrame(rafHandle);
    rafHandle = null;
  }
  for (const [paramId, value] of rafPendingSets.entries()) {
    sendJson({
      v: PROTOCOL_VERSION,
      type: 'param.set',
      payload: { instanceId, paramId, value },
    });
  }
  rafPendingSets.clear();
}

function scheduleReconcile(
  paramId: string,
  value: number,
  displayText: string | undefined,
  delayMs: number,
) {
  const prev = pendingReconcile.get(paramId);
  if (prev) window.clearTimeout(prev.timer);
  const timer = window.setTimeout(
    () => {
      pendingReconcile.delete(paramId);
      if (activeGestures.has(paramId)) return;
      useRemoteStore.setState((st) => {
        const existing = st.params[paramId];
        if (!existing) return st;
        return {
          params: {
            ...st.params,
            [paramId]: {
              ...existing,
              value,
              displayText: displayText ?? existing.displayText,
            },
          },
        };
      });
    },
    Math.max(10, delayMs),
  );
  pendingReconcile.set(paramId, { value, displayText, timer });
}

function buildWsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/client`;
}

function handleBinaryMessage(buf: ArrayBuffer) {
  const decoded: DecodedMeterFrame | null = decodeBinaryMeterFrame(buf);
  if (!decoded) return;
  if (meterSink.shortId !== null && decoded.instanceShortId !== meterSink.shortId) {
    return;
  }
  if (!isNewerSeq(decoded.seq, meterSink.lastSeq)) return;
  meterSink.lastSeq = decoded.seq;
  if (decoded.levels) {
    const levels = decoded.levels;
    meterSink.latestLevels = levels;
    for (const listener of meterSink.frameListeners) listener(levels);
  }
  if (decoded.spectrum) meterSink.latestSpectrum = decoded.spectrum;
}

/** Opens `snap` as the active instance (subscribe response, or a demo instance being opened). */
function applySnapshot(snap: InstanceSnapshot) {
  const st = useRemoteStore.getState();
  const paramMap: Record<string, ParamDescriptor> = {};
  for (const p of snap.params ?? []) {
    if (isParamDescriptor(p)) {
      paramMap[p.id] = p;
      continue;
    }
    // compact snapshot: values only, definitions are the ones already held for this schemaHash
    const known = st.params[p.id];
    if (known) {
      paramMap[p.id] = {
        ...known,
        value: p.value,
        displayText: p.displayText ?? known.displayText,
      };
    }
  }
  meterSink.shortId = snap.instanceShortId;
  meterSink.lastSeq = null;
  meterSink.latestLevels = null;
  meterSink.latestSpectrum = null;
  const listed = st.instances.find((i) => i.instanceId === snap.instanceId);
  const kept = st.activeInstance?.instanceId === snap.instanceId ? st.activeInstance : null;
  useRemoteStore.setState({
    snapshot: snap,
    params: paramMap,
    activeInstanceId: snap.instanceId,
    activeInstance: listed ?? kept,
    activeInstanceMissing: false,
  });
}

function resetMeterSink() {
  meterSink.latestLevels = null;
  meterSink.latestSpectrum = null;
  meterSink.lastSeq = null;
  meterSink.shortId = null;
}

const FATAL_AUTH_CODES: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  'AUTH_INVALID',
  'AUTH_REJECTED',
  'AUTH_REQUIRED',
  'SESSION_CONFLICT',
]);

/**
 * Applies one hub → client message. `msg` only passed the envelope check in
 * parseHubToClientMessage, so unknown `type`s reach the default branch and are ignored (§7).
 */
function handleHubMessage(msg: HubToClientMessage) {
  const st = useRemoteStore.getState();

  switch (msg.type) {
    case 'sys.pong': {
      if (pongTimeoutTimer !== null) {
        window.clearTimeout(pongTimeoutTimer);
        pongTimeoutTimer = null;
      }
      break;
    }
    case 'auth.challenge': {
      sendHello(msg.payload.challenge, msg.payload.pairCommitment);
      break;
    }
    case 'auth.pending': {
      let approvalCode = msg.payload.approvalCode;
      if (pendingPair) {
        // The code shown here is computed on the phone: the hub's nonce must be the one it
        // committed to before it saw our key, else something on the way swapped the key.
        const nonce = msg.payload.hubNonce;
        if (!isHex32(nonce) || pairCommitmentOf(nonce) !== pendingPair.commitment) {
          endWithError(
            'Pairing stopped: the connection could not be verified. Scan the QR code on your computer again.',
          );
          break;
        }
        approvalCode = pairingCode(nonce, pendingPair.keyPair.publicKey);
      }
      useRemoteStore.setState({
        phase: 'pending_approval',
        approvalCode,
        errorMessage: null,
      });
      break;
    }
    case 'auth.ok': {
      memorySessionToken = msg.payload.sessionToken;
      connectedAtMs = Date.now();
      if (pendingPair && msg.payload.deviceId) {
        saveStoredDevice({
          hubId: msg.payload.hubId,
          deviceId: msg.payload.deviceId,
          secretKey: pendingPair.keyPair.secretKey,
        });
        usingRememberedDevice = true;
      }
      pendingPair = null;
      connectIntent = { kind: 'reconnect' };
      reconnectBackoffMs = 500;
      useRemoteStore.setState({
        phase: 'connected',
        approvalCode: null,
        errorMessage: null,
        clientId: msg.payload.clientId,
        ...(st.demo && !demoUntilExit ? { ...endDemo(), listNotice: { kind: 'connected' } } : {}),
      });
      // Start 5s application-layer heartbeat
      pingTimer = window.setInterval(() => {
        sendJson({ v: PROTOCOL_VERSION, type: 'sys.ping', id: nextCommandId(), payload: {} });
      }, 5000);
      // Re-subscribe if returning from reconnect
      if (st.activeInstanceId && !st.demo) {
        sendJson({
          v: PROTOCOL_VERSION,
          type: 'instance.subscribe',
          payload: { instanceId: st.activeInstanceId, meters: true, meterHz: 30 },
        });
      }
      break;
    }
    case 'instances.list': {
      const list = msg.payload.instances ?? [];
      hubInstances = list;
      if (st.demo) break;
      const listed = st.activeInstanceId
        ? list.find((i) => i.instanceId === st.activeInstanceId)
        : undefined;
      const missing = st.activeInstanceId ? listed === undefined : false;
      useRemoteStore.setState({
        instances: list,
        activeInstance: listed ?? st.activeInstance,
        activeInstanceMissing: missing,
      });
      if (missing) scheduleClosedCheck();
      else cancelClosedCheck();
      break;
    }
    case 'instance.snapshot': {
      if (st.demo) break; // asked for before Demo Mode started
      applySnapshot(msg.payload);
      break;
    }
    case 'param.update': {
      const { instanceId, originClientId: origin, changes } = msg.payload;
      if (instanceId !== st.activeInstanceId) break;
      const now = Date.now();
      useRemoteStore.setState((cur) => {
        const next = { ...cur.params };
        let mutated = false;
        for (const ch of changes ?? []) {
          const existing = next[ch.id];
          if (!existing) continue;
          const until = suppressEchoUntil.get(ch.id) ?? 0;
          const suppressed =
            activeGestures.has(ch.id) ||
            now < until ||
            (origin !== undefined && origin === cur.clientId);
          if (suppressed) {
            // Always reflect authoritative displayText; defer non-self value for trailing reconciliation
            if (ch.displayText !== undefined && ch.displayText !== existing.displayText) {
              next[ch.id] = { ...existing, displayText: ch.displayText };
              mutated = true;
            }
            if (origin !== cur.clientId && !activeGestures.has(ch.id)) {
              scheduleReconcile(ch.id, ch.value, ch.displayText, until - now);
            }
          } else {
            next[ch.id] = {
              ...existing,
              value: ch.value,
              displayText: ch.displayText ?? existing.displayText,
            };
            mutated = true;
          }
        }
        return mutated ? { params: next } : cur;
      });
      break;
    }
    case 'state.update': {
      const { instanceId, patch } = msg.payload;
      useRemoteStore.setState((cur) => {
        if (!cur.snapshot || cur.snapshot.instanceId !== instanceId) return cur;
        return {
          snapshot: {
            ...cur.snapshot,
            state: { ...cur.snapshot.state, ...patch },
          },
        };
      });
      break;
    }
    case 'sys.error': {
      const code = msg.payload.code;
      if (FATAL_AUTH_CODES.has(code)) {
        memorySessionToken = null;
        let message =
          code === 'SESSION_CONFLICT'
            ? 'Disconnected because this session was opened on another device. Scan the QR code on your computer again.'
            : 'This phone is no longer allowed to connect. Scan the QR code on your computer again.';
        if (usingRememberedDevice) {
          if (code === 'AUTH_INVALID') {
            // The hub no longer knows this device (forgotten on the PC, or a new hub).
            clearStoredDevice();
            message =
              'This device is no longer remembered by your computer. Scan the QR code on your computer to pair again.';
          } else if (code === 'SESSION_CONFLICT') {
            message =
              'This device connected again in another tab or window. Reload this page to use it here.';
          } else if (code === 'AUTH_REJECTED') {
            message =
              'Disconnected from the computer. Reload this page to connect again, or scan the QR code if it was forgotten.';
          }
        }
        endWithError(message);
      }
      break;
    }
    case 'command.result':
      settleCommand(msg.id, {
        ok: msg.payload.ok,
        data: msg.payload.data,
        error: msg.payload.error,
      });
      break;
    default:
      // Types this build does not know.
      break;
  }
}

function deviceName(): string {
  return describeDevice();
}

/** Closes the socket for good and shows `message` on the pairing screen. */
function endWithError(message: string) {
  clearTimers();
  pendingPair = null;
  if (ws) {
    ws.onclose = null;
    ws.close();
    ws = null;
  }
  useRemoteStore.setState({ phase: 'fatal_auth', approvalCode: null, errorMessage: message });
}

/** Whether a dropped connection can come back without the QR code. */
function canReconnect(): boolean {
  return memorySessionToken !== null || loadStoredDevice() !== null;
}

/**
 * Answers the hub's auth.challenge (docs/02 §4.1). Pairing sends this phone's public key (the
 * remembered key for this hub if there is one); reconnecting signs the challenge as the
 * remembered device, or falls back to the in-memory session token.
 */
function sendHello(challenge: string, pairCommitment: string) {
  const base = { minV: 1, maxV: 1, deviceName: deviceName() };
  if (connectIntent.kind === 'pair') {
    // Re-pairing keeps the key this page already holds for the hub (a typed code does not name
    // the hub; the page's origin is the hub anyway), so the hub updates the same device.
    const stored = loadStoredDevice();
    const keyPair =
      stored && (!connectIntent.hubId || connectIntent.hubId === stored.hubId)
        ? { secretKey: stored.secretKey, publicKey: publicKeyOf(stored.secretKey) }
        : createDeviceKeyPair();
    pendingPair = { keyPair, commitment: pairCommitment };
    usingRememberedDevice = false;
    sendJson({
      v: PROTOCOL_VERSION,
      type: 'auth.hello',
      payload: {
        ...base,
        pairToken: connectIntent.pairToken,
        pairCode: connectIntent.pairCode,
        devicePublicKey: keyPair.publicKey,
      },
    });
    return;
  }
  const stored = loadStoredDevice();
  if (stored) {
    usingRememberedDevice = true;
    sendJson({
      v: PROTOCOL_VERSION,
      type: 'auth.hello',
      payload: {
        ...base,
        deviceId: stored.deviceId,
        deviceSignature: signChallenge(stored.secretKey, stored.hubId, stored.deviceId, challenge),
      },
    });
    return;
  }
  if (memorySessionToken) {
    usingRememberedDevice = false;
    sendJson({
      v: PROTOCOL_VERSION,
      type: 'auth.hello',
      payload: { ...base, sessionToken: memorySessionToken },
    });
    return;
  }
  endWithError('The connection has ended. Scan the QR code on your computer again.');
}

function openWebSocket(intent: ConnectIntent) {
  clearTimers();
  if (ws) {
    ws.onclose = null;
    ws.close();
    ws = null;
  }
  connectIntent = intent;
  pendingPair = null;

  const socket = new WebSocket(buildWsUrl());
  socket.binaryType = 'arraybuffer';
  ws = socket;
  // auth.hello goes out once the hub's auth.challenge arrives (handleHubMessage).

  socket.onmessage = (ev) => {
    if (ev.data instanceof ArrayBuffer) {
      if (!useRemoteStore.getState().demo) handleBinaryMessage(ev.data);
      return;
    }
    if (typeof ev.data !== 'string') return;
    const msg = parseHubToClientMessage(ev.data);
    if (msg) handleHubMessage(msg);
  };

  socket.onclose = () => {
    clearTimers();
    activeGestures.clear();
    rafPendingSets.clear();
    const cur = useRemoteStore.getState();
    if (cur.phase === 'fatal_auth' || !canReconnect()) {
      if (cur.phase !== 'fatal_auth') {
        useRemoteStore.setState({
          phase: 'fatal_auth',
          errorMessage: 'The connection has ended. Scan the QR code on your computer again.',
        });
      }
      return;
    }
    // The open view is mounted again after the reconnect; it then starts in the editor as usual
    // (the user may have left the browser long ago).
    useRemoteStore.setState({ phase: 'reconnecting', startInPresets: false });
    const delay = reconnectBackoffMs;
    reconnectBackoffMs = Math.min(5000, reconnectBackoffMs * 2);
    reconnectTimer = window.setTimeout(() => {
      openWebSocket({ kind: 'reconnect' });
    }, delay);
  };
}

// iOS Safari sleep/resume fast liveness probe & gesture failsafe
if (typeof window !== 'undefined') {
  const probeLiveness = () => {
    const cur = useRemoteStore.getState();
    if (cur.phase !== 'connected' || !ws) return;
    if (ws.readyState !== WebSocket.OPEN) {
      openWebSocket({ kind: 'reconnect' });
      return;
    }
    sendJson({ v: PROTOCOL_VERSION, type: 'sys.ping', id: nextCommandId(), payload: {} });
    if (pongTimeoutTimer !== null) window.clearTimeout(pongTimeoutTimer);
    pongTimeoutTimer = window.setTimeout(() => {
      if (canReconnect()) openWebSocket({ kind: 'reconnect' });
    }, 1500);
  };

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      useRemoteStore.getState().flushAllGestures();
    } else {
      probeLiveness();
    }
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) probeLiveness();
  });
  window.addEventListener('online', probeLiveness);
  window.addEventListener('pagehide', () => useRemoteStore.getState().flushAllGestures());
  window.addEventListener('blur', () => useRemoteStore.getState().flushAllGestures());
}

export const useRemoteStore = create<RemoteStoreState>((set, get) => ({
  phase: 'idle',
  demo: false,
  approvalCode: null,
  errorMessage: null,
  clientId: null,
  instances: [],
  activeInstanceId: null,
  activeInstance: null,
  activeInstanceMissing: false,
  startInPresets: false,
  listNotice: null,
  snapshot: null,
  params: {},

  connectWithPairToken: (pairToken: string, hubId?: string) => {
    set({ phase: 'connecting', errorMessage: null, approvalCode: null });
    openWebSocket({ kind: 'pair', pairToken, hubId });
  },

  connectWithPairCode: (pairCode: string) => {
    set({ phase: 'connecting', errorMessage: null, approvalCode: null });
    openWebSocket({ kind: 'pair', pairCode });
  },

  resumeRememberedDevice: () => {
    if (!loadStoredDevice()) return false;
    set({ phase: 'connecting', errorMessage: null, approvalCode: null });
    openWebSocket({ kind: 'reconnect' });
    return true;
  },

  reportInvalidPairLink: () => {
    set({
      phase: 'idle',
      approvalCode: null,
      errorMessage: "Couldn't read the QR code. Scan the QR code on your computer again.",
    });
  },

  enterDemoMode: (instances: readonly DemoInstance[], { untilExit = false } = {}) => {
    if (get().phase === 'connected' && !untilExit) return;
    cancelClosedCheck();
    set({
      ...endDemo(),
      demo: true,
      instances: instances.map((d) => d.info),
      listNotice: null,
    });
    demoInstances = instances;
    demoUntilExit = untilExit;
    demoSeq = 0;
    const startTs = performance.now();
    demoTimer = window.setInterval(() => {
      const demo = activeDemo;
      if (document.hidden || !demo?.tick) return;
      const out = demo.tick({
        tSec: (performance.now() - startTs) / 1000,
        params: get().params,
        isGesturing: (paramId) => activeGestures.has(paramId),
      });
      if (out.levels) {
        demoSeq += 1;
        handleBinaryMessage(encodeLevelMeterFrame(demo.info.instanceShortId, demoSeq, out.levels));
      }
      if (out.spectrum) {
        demoSeq += 1;
        handleBinaryMessage(encodeSpectrumFrame(demo.info.instanceShortId, demoSeq, out.spectrum));
      }
      const patch = out.statePatch;
      if (patch) {
        set((cur) =>
          cur.snapshot
            ? { snapshot: { ...cur.snapshot, state: { ...cur.snapshot.state, ...patch } } }
            : {},
        );
      }
      const changes = out.paramChanges ?? [];
      if (changes.length === 0) return;
      set((cur) => {
        const next = { ...cur.params };
        for (const { id, value } of changes) {
          const p = next[id];
          if (p) next[id] = { ...p, value, displayText: demo.formatDisplayText(id, value) };
        }
        return { params: next };
      });
    }, 33);
  },

  exitDemoMode: () => {
    if (!get().demo) return;
    set({ ...endDemo(), instances: get().phase === 'connected' ? hubInstances : [] });
  },

  selectInstance: (instanceId, { presets = false } = {}) => {
    const st = get();
    cancelClosedCheck();
    set({ listNotice: null, startInPresets: presets });
    if (st.demo) {
      const demo = demoInstances.find((d) => d.info.instanceId === instanceId);
      if (!demo) return;
      activeDemo = demo;
      const snapshot = demo.createSnapshot();
      // It may have been bypassed from the list (a new snapshot is not).
      const bypassed = st.instances.find((i) => i.instanceId === instanceId)?.bypassed;
      applySnapshot({
        ...snapshot,
        params: snapshot.params.map((p) =>
          p.id === BYPASS_PARAM_ID && bypassed
            ? { ...p, value: 1, displayText: demo.formatDisplayText(p.id, 1) }
            : p,
        ),
      });
      return;
    }
    set({
      activeInstanceId: instanceId,
      activeInstance: st.instances.find((i) => i.instanceId === instanceId) ?? null,
      activeInstanceMissing: false,
    });
    sendJson({
      v: PROTOCOL_VERSION,
      type: 'instance.subscribe',
      payload: {
        instanceId,
        meters: true,
        meterHz: 30,
      },
    });
  },

  leaveInstance: () => {
    const st = get();
    cancelClosedCheck();
    get().flushAllGestures();
    if (st.activeInstanceId && isLive(st)) {
      sendJson({
        v: PROTOCOL_VERSION,
        type: 'instance.unsubscribe',
        payload: { instanceId: st.activeInstanceId },
      });
    }
    activeDemo = null;
    resetMeterSink();
    set({
      activeInstanceId: null,
      activeInstance: null,
      activeInstanceMissing: false,
      snapshot: null,
      params: {},
    });
  },

  dismissListNotice: () => set({ listNotice: null }),

  beginParam: (paramId: string) => {
    const st = get();
    if (!st.activeInstanceId) return;
    activeGestures.add(paramId);
    if (isLive(st)) {
      sendJson({
        v: PROTOCOL_VERSION,
        type: 'param.begin',
        payload: { instanceId: st.activeInstanceId, paramId },
      });
    }
  },

  setParam: (paramId: string, normValue: number) => {
    const clamped = Math.min(1, Math.max(0, Number.isFinite(normValue) ? normValue : 0));
    const st = get();
    if (!st.activeInstanceId) return;

    set((cur) => {
      const existing = cur.params[paramId];
      if (!existing) return cur;
      // Connected: the plugin's param.update brings the new displayText. Demo: simulate it.
      const displayText =
        cur.demo && activeDemo
          ? activeDemo.formatDisplayText(paramId, clamped)
          : existing.displayText;
      return {
        params: {
          ...cur.params,
          [paramId]: { ...existing, value: clamped, displayText },
        },
      };
    });

    if (isLive(st)) {
      const instId = st.activeInstanceId;
      rafPendingSets.set(paramId, clamped);
      if (rafHandle === null) {
        rafHandle = window.requestAnimationFrame(() => {
          flushRafParamSets(instId);
        });
      }
    }
  },

  endParam: (paramId: string) => {
    const st = get();
    if (!st.activeInstanceId) return;
    if (isLive(st)) {
      // Flush pending rAF value synchronously before param.end to avoid dropped final value
      flushRafParamSets(st.activeInstanceId);
      sendJson({
        v: PROTOCOL_VERSION,
        type: 'param.end',
        payload: { instanceId: st.activeInstanceId, paramId },
      });
    }
    activeGestures.delete(paramId);
    suppressEchoUntil.set(paramId, Date.now() + 150);
  },

  flushAllGestures: () => {
    const st = get();
    if (!st.activeInstanceId || activeGestures.size === 0) return;
    if (isLive(st)) {
      flushRafParamSets(st.activeInstanceId);
      for (const paramId of activeGestures) {
        sendJson({
          v: PROTOCOL_VERSION,
          type: 'param.end',
          payload: { instanceId: st.activeInstanceId, paramId },
        });
      }
    }
    activeGestures.clear();
  },

  setBypassed: (instanceId: string, bypassed: boolean) => {
    const st = get();
    const listed = st.instances.find((i) => i.instanceId === instanceId);
    if (listed?.bypassed === undefined || listed.bypassed === bypassed) return;
    const value = bypassed ? 1 : 0;
    const mark = (i: PublicInstanceInfo) => (i.instanceId === instanceId ? { ...i, bypassed } : i);
    set((cur) => {
      const param = cur.activeInstanceId === instanceId ? cur.params[BYPASS_PARAM_ID] : undefined;
      return {
        instances: cur.instances.map(mark),
        activeInstance: cur.activeInstance && mark(cur.activeInstance),
        params: param ? { ...cur.params, [BYPASS_PARAM_ID]: { ...param, value } } : cur.params,
      };
    });
    if (!isLive(st)) return;
    const target = { instanceId, paramId: BYPASS_PARAM_ID };
    sendJson({ v: PROTOCOL_VERSION, type: 'param.begin', payload: target });
    sendJson({ v: PROTOCOL_VERSION, type: 'param.set', payload: { ...target, value } });
    sendJson({ v: PROTOCOL_VERSION, type: 'param.end', payload: target });
  },

  invokeCommand: (request: CommandRequest, instanceId?: string) => {
    const st = get();
    const targetId = instanceId ?? st.activeInstanceId;
    if (!targetId) return;
    if (st.demo) {
      const demo = activeDemo;
      if (!demo?.invokeCommand || targetId !== demo.info.instanceId) return;
      set((cur) => {
        if (!cur.snapshot) return cur;
        const patch = demo.invokeCommand?.(request, cur.snapshot.state);
        if (!patch) return cur;
        return { snapshot: { ...cur.snapshot, state: { ...cur.snapshot.state, ...patch } } };
      });
      return;
    }
    if (st.phase === 'connected') {
      const payload: CommandInvokePayload = { ...request, instanceId: targetId };
      sendJson({
        v: PROTOCOL_VERSION,
        type: 'command.invoke',
        id: nextCommandId(),
        payload,
      });
    }
  },

  requestCommand: (request: CommandRequest, instanceId?: string) => {
    const st = get();
    const targetId = instanceId ?? st.activeInstanceId;
    if (!targetId) return Promise.resolve({ ok: false, error: 'NO_INSTANCE' });
    if (st.demo) {
      const demo = activeDemo;
      if (!demo || targetId !== demo.info.instanceId) {
        return Promise.resolve({ ok: false, error: 'NO_INSTANCE' });
      }
      if (request.command === 'param.parseText') {
        return Promise.resolve(demoParseText(demo, request.args.paramId, request.args.text));
      }
      get().invokeCommand(request, targetId);
      return Promise.resolve({ ok: true });
    }
    if (st.phase !== 'connected') return Promise.resolve({ ok: false, error: 'DISCONNECTED' });
    const id = nextCommandId();
    return new Promise<CommandOutcome>((resolve) => {
      const timer = window.setTimeout(
        () => settleCommand(id, { ok: false, error: 'TIMEOUT' }),
        COMMAND_RESULT_TIMEOUT_MS,
      );
      pendingResults.set(id, { resolve, timer });
      const payload: CommandInvokePayload = { ...request, instanceId: targetId };
      sendJson({ v: PROTOCOL_VERSION, type: 'command.invoke', id, payload });
    });
  },

  reorderInstances: (instanceIds: readonly string[]) => {
    const st = get();
    const next = orderInstances(st.instances, instanceIds);
    if (next.every((inst, i) => inst === st.instances[i])) return;
    set({ instances: next });
    if (isLive(st)) {
      sendJson({
        v: PROTOCOL_VERSION,
        type: 'instances.reorder',
        payload: { instanceIds: next.map((i) => i.instanceId) },
      });
    }
  },
}));
