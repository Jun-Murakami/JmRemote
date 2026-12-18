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
import { orderInstances } from '../instanceOrder';

export type ConnectionPhase =
  'idle' | 'connecting' | 'pending_approval' | 'connected' | 'reconnecting' | 'fatal_auth' | 'demo';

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
  phase: ConnectionPhase;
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
  snapshot: InstanceSnapshot | null;
  params: Record<string, ParamDescriptor>;

  connectWithPairToken: (pairToken: string) => void;
  /** The QR link carried a pair parameter that is not a valid token: show an error, send nothing. */
  reportInvalidPairLink: () => void;
  /** Runs without a hub against simulated instances; opens the first one. */
  enterDemoMode: (instances: readonly DemoInstance[]) => void;
  exitDemoMode: () => void;
  selectInstance: (instanceId: string) => void;
  leaveInstance: () => void;
  beginParam: (paramId: string) => void;
  setParam: (paramId: string, normValue: number) => void;
  endParam: (paramId: string) => void;
  flushAllGestures: () => void;
  /** Sends `command.invoke` to `instanceId` (default: the active instance). */
  invokeCommand: (request: CommandRequest, instanceId?: string) => void;
  /**
   * Puts the instance list in this order (the ids after a drag). Shown at once; the hub keeps the
   * order and sends every phone the reordered list (Demo Mode: this phone only).
   */
  reorderInstances: (instanceIds: readonly string[]) => void;
}

// Module-scoped non-React runtime state (memory-only sessionToken per OQ-06)
let ws: WebSocket | null = null;
let memorySessionToken: string | null = null;
let reconnectTimer: number | null = null;
let reconnectBackoffMs = 500;
let pingTimer: number | null = null;
let pongTimeoutTimer: number | null = null;
let demoTimer: number | null = null;
let demoSeq = 0;
let demoInstances: readonly DemoInstance[] = [];
/** The simulated instance that is open in Demo Mode (null on the instance list). */
let activeDemo: DemoInstance | null = null;

const activeGestures = new Set<string>();
const suppressEchoUntil = new Map<string, number>();
const pendingReconcile = new Map<string, { value: number; displayText?: string; timer: number }>();
const rafPendingSets = new Map<string, number>();
let rafHandle: number | null = null;

function clearTimers() {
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

function stopDemoTimer() {
  if (demoTimer !== null) {
    window.clearInterval(demoTimer);
    demoTimer = null;
  }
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
    case 'auth.pending': {
      useRemoteStore.setState({
        phase: 'pending_approval',
        approvalCode: msg.payload.approvalCode,
        errorMessage: null,
      });
      break;
    }
    case 'auth.ok': {
      memorySessionToken = msg.payload.sessionToken;
      reconnectBackoffMs = 500;
      useRemoteStore.setState({
        phase: 'connected',
        approvalCode: null,
        errorMessage: null,
        clientId: msg.payload.clientId,
      });
      // Start 5s application-layer heartbeat
      pingTimer = window.setInterval(() => {
        sendJson({ v: PROTOCOL_VERSION, type: 'sys.ping', id: nextCommandId(), payload: {} });
      }, 5000);
      // Re-subscribe if returning from reconnect
      if (st.activeInstanceId) {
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
      const listed = st.activeInstanceId
        ? list.find((i) => i.instanceId === st.activeInstanceId)
        : undefined;
      useRemoteStore.setState({
        instances: list,
        activeInstance: listed ?? st.activeInstance,
        activeInstanceMissing: st.activeInstanceId ? listed === undefined : false,
      });
      break;
    }
    case 'instance.snapshot': {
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
        clearTimers();
        if (ws) {
          ws.onclose = null;
          ws.close();
          ws = null;
        }
        useRemoteStore.setState({
          phase: 'fatal_auth',
          approvalCode: null,
          errorMessage:
            code === 'SESSION_CONFLICT'
              ? 'Disconnected because this session was opened on another device. Scan the QR code on your computer again.'
              : 'This phone is no longer allowed to connect. Scan the QR code on your computer again.',
        });
      }
      break;
    }
    default:
      // command.result (nothing waits for it yet) and types this build does not know.
      break;
  }
}

function openWebSocket(pairToken: string | null) {
  clearTimers();
  stopDemoTimer();
  if (ws) {
    ws.onclose = null;
    ws.close();
    ws = null;
  }

  const socket = new WebSocket(buildWsUrl());
  socket.binaryType = 'arraybuffer';
  ws = socket;

  socket.onopen = () => {
    const deviceName = navigator.userAgent.includes('iPhone')
      ? 'iPhone (Safari)'
      : navigator.userAgent.includes('iPad')
        ? 'iPad (Safari)'
        : navigator.userAgent.includes('Android')
          ? 'Android (Chrome)'
          : 'Mobile Browser';
    sendJson({
      v: PROTOCOL_VERSION,
      type: 'auth.hello',
      payload: {
        minV: 1,
        maxV: 1,
        pairToken: pairToken ?? undefined,
        sessionToken: pairToken ? undefined : (memorySessionToken ?? undefined),
        deviceName,
      },
    });
  };

  socket.onmessage = (ev) => {
    if (ev.data instanceof ArrayBuffer) {
      handleBinaryMessage(ev.data);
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
    if (cur.phase === 'fatal_auth' || cur.phase === 'demo' || !memorySessionToken) {
      if (cur.phase !== 'fatal_auth' && cur.phase !== 'demo') {
        useRemoteStore.setState({
          phase: 'fatal_auth',
          errorMessage: 'The connection has ended. Scan the QR code on your computer again.',
        });
      }
      return;
    }
    useRemoteStore.setState({ phase: 'reconnecting' });
    const delay = reconnectBackoffMs;
    reconnectBackoffMs = Math.min(5000, reconnectBackoffMs * 2);
    reconnectTimer = window.setTimeout(() => {
      openWebSocket(null);
    }, delay);
  };
}

// iOS Safari sleep/resume fast liveness probe & gesture failsafe
if (typeof window !== 'undefined') {
  const probeLiveness = () => {
    const cur = useRemoteStore.getState();
    if (cur.phase !== 'connected' || !ws) return;
    if (ws.readyState !== WebSocket.OPEN) {
      openWebSocket(null);
      return;
    }
    sendJson({ v: PROTOCOL_VERSION, type: 'sys.ping', id: nextCommandId(), payload: {} });
    if (pongTimeoutTimer !== null) window.clearTimeout(pongTimeoutTimer);
    pongTimeoutTimer = window.setTimeout(() => {
      if (memorySessionToken) openWebSocket(null);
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
  approvalCode: null,
  errorMessage: null,
  clientId: null,
  instances: [],
  activeInstanceId: null,
  activeInstance: null,
  activeInstanceMissing: false,
  snapshot: null,
  params: {},

  connectWithPairToken: (pairToken: string) => {
    set({ phase: 'connecting', errorMessage: null, approvalCode: null });
    openWebSocket(pairToken);
  },

  reportInvalidPairLink: () => {
    set({
      phase: 'idle',
      approvalCode: null,
      errorMessage: "Couldn't read the QR code. Scan the QR code on your computer again.",
    });
  },

  enterDemoMode: (instances: readonly DemoInstance[]) => {
    clearTimers();
    if (ws) {
      ws.onclose = null;
      ws.close();
      ws = null;
    }
    demoInstances = instances;
    activeDemo = null;
    demoSeq = 0;
    set({
      phase: 'demo',
      clientId: 'demo-client',
      instances: instances.map((d) => d.info),
      activeInstanceId: null,
      activeInstance: null,
      activeInstanceMissing: false,
      snapshot: null,
      params: {},
      errorMessage: null,
    });
    const first = instances[0];
    if (first) get().selectInstance(first.info.instanceId);

    stopDemoTimer();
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
    stopDemoTimer();
    demoInstances = [];
    activeDemo = null;
    resetMeterSink();
    set({
      phase: 'idle',
      instances: [],
      activeInstanceId: null,
      activeInstance: null,
      snapshot: null,
      params: {},
    });
  },

  selectInstance: (instanceId: string) => {
    const st = get();
    if (st.phase === 'demo') {
      const demo = demoInstances.find((d) => d.info.instanceId === instanceId);
      if (!demo) return;
      activeDemo = demo;
      applySnapshot(demo.createSnapshot());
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
    get().flushAllGestures();
    if (st.activeInstanceId && st.phase === 'connected') {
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

  beginParam: (paramId: string) => {
    const st = get();
    if (!st.activeInstanceId) return;
    activeGestures.add(paramId);
    if (st.phase === 'connected') {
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
        cur.phase === 'demo' && activeDemo
          ? activeDemo.formatDisplayText(paramId, clamped)
          : existing.displayText;
      return {
        params: {
          ...cur.params,
          [paramId]: { ...existing, value: clamped, displayText },
        },
      };
    });

    if (st.phase === 'connected') {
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
    if (st.phase === 'connected') {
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
    if (st.phase === 'connected') {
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

  invokeCommand: (request: CommandRequest, instanceId?: string) => {
    const st = get();
    const targetId = instanceId ?? st.activeInstanceId;
    if (!targetId) return;
    if (st.phase === 'demo') {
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

  reorderInstances: (instanceIds: readonly string[]) => {
    const st = get();
    const next = orderInstances(st.instances, instanceIds);
    if (next.every((inst, i) => inst === st.instances[i])) return;
    set({ instances: next });
    if (st.phase === 'connected') {
      sendJson({
        v: PROTOCOL_VERSION,
        type: 'instances.reorder',
        payload: { instanceIds: next.map((i) => i.instanceId) },
      });
    }
  },
}));
