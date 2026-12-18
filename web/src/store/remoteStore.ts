import { create } from 'zustand';
import {
  buildDemoMeterFrame,
  createDemoSnapshot,
  DEMO_INSTANCE_ID,
  DEMO_INSTANCES,
  formatDemoDisplayText,
} from '../protocol/demoMock';
import {
  decodeBinaryMeterFrame,
  isNewerSeq,
  isParamDescriptor,
  nextCommandId,
  parseHubToClientMessage,
  PROTOCOL_VERSION,
  type ClientToHubMessage,
  type CommandInvokePayload,
  type CommandRequest,
  type DecodedMeterFrame,
  type ErrorCode,
  type HubToClientMessage,
  type InstanceSnapshot,
  type ParamDescriptor,
  type PublicInstanceInfo,
} from '../protocol/types';

export type ConnectionPhase =
  | 'idle'
  | 'connecting'
  | 'pending_approval'
  | 'connected'
  | 'reconnecting'
  | 'fatal_auth'
  | 'demo';

export interface MeterSink {
  latestLevels: Float32Array | null;
  latestSpectrum: Uint8Array | null;
  lastSeq: number | null;
  shortId: number | null;
}

// High-frequency meter buffer kept outside React state to avoid 30-60Hz re-renders.
export const meterSink: MeterSink = {
  latestLevels: null,
  latestSpectrum: null,
  lastSeq: null,
  shortId: null,
};

interface RemoteStoreState {
  phase: ConnectionPhase;
  approvalCode: string | null;
  errorMessage: string | null;
  clientId: string | null;
  instances: PublicInstanceInfo[];
  activeInstanceId: string | null;
  activeInstanceMissing: boolean;
  snapshot: InstanceSnapshot | null;
  params: Record<string, ParamDescriptor>;

  connectWithPairToken: (pairToken: string) => void;
  enterDemoMode: () => void;
  exitDemoMode: () => void;
  selectInstance: (instanceId: string) => void;
  leaveInstance: () => void;
  beginParam: (paramId: string) => void;
  setParam: (paramId: string, normValue: number) => void;
  endParam: (paramId: string) => void;
  flushAllGestures: () => void;
  /** Sends `command.invoke` to `instanceId` (default: the active instance). */
  invokeCommand: (request: CommandRequest, instanceId?: string) => void;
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
  const timer = window.setTimeout(() => {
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
  }, Math.max(10, delayMs));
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
  if (decoded.levels) meterSink.latestLevels = decoded.levels;
  if (decoded.spectrum) meterSink.latestSpectrum = decoded.spectrum;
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
      const stillExists = st.activeInstanceId
        ? list.some((i) => i.instanceId === st.activeInstanceId)
        : true;
      useRemoteStore.setState({
        instances: list,
        activeInstanceMissing: st.activeInstanceId ? !stillExists : false,
      });
      break;
    }
    case 'instance.snapshot': {
      const snap = msg.payload;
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
      useRemoteStore.setState({
        snapshot: snap,
        params: paramMap,
        activeInstanceId: snap.instanceId,
        activeInstanceMissing: false,
      });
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
              ? '別端末とのセッション重複を検知したため切断しました。QR コードを再スキャンしてください。'
              : '認証が無効または終了しました。PC の QR コードを再度読み取ってください。',
        });
      }
      break;
    }
    case 'command.result':
    default:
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
          errorMessage: '接続が終了しました。PC の QR コードを再度読み取ってください。',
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
  activeInstanceMissing: false,
  snapshot: null,
  params: {},

  connectWithPairToken: (pairToken: string) => {
    set({ phase: 'connecting', errorMessage: null, approvalCode: null });
    openWebSocket(pairToken);
  },

  enterDemoMode: () => {
    clearTimers();
    if (ws) {
      ws.onclose = null;
      ws.close();
      ws = null;
    }
    const snap = createDemoSnapshot();
    const paramMap: Record<string, ParamDescriptor> = {};
    for (const p of snap.params) if (isParamDescriptor(p)) paramMap[p.id] = p;
    meterSink.shortId = snap.instanceShortId;
    meterSink.lastSeq = null;
    demoSeq = 0;

    set({
      phase: 'demo',
      clientId: 'demo-client',
      instances: DEMO_INSTANCES,
      activeInstanceId: DEMO_INSTANCE_ID,
      activeInstanceMissing: false,
      snapshot: snap,
      params: paramMap,
      errorMessage: null,
    });

    stopDemoTimer();
    const startTs = performance.now();
    demoTimer = window.setInterval(() => {
      if (document.hidden) return;
      const st = get();
      const playing = (st.params.TRANSPORT_PLAYING?.value ?? 0) >= 0.5;
      demoSeq += 1;
      const tSec = (performance.now() - startTs) / 1000;
      handleBinaryMessage(buildDemoMeterFrame(demoSeq, tSec, playing));
      if (playing && !activeGestures.has('TRANSPORT_SEEK_NORM')) {
        const curSeek = st.params.TRANSPORT_SEEK_NORM?.value ?? 0;
        const nextSeek = (curSeek + 1 / (30 * 214)) % 1;
        set((cur) => {
          const p = cur.params.TRANSPORT_SEEK_NORM;
          if (!p) return cur;
          return {
            params: {
              ...cur.params,
              TRANSPORT_SEEK_NORM: {
                ...p,
                value: nextSeek,
                displayText: formatDemoDisplayText('TRANSPORT_SEEK_NORM', nextSeek),
              },
            },
          };
        });
      }
    }, 33);
  },

  exitDemoMode: () => {
    stopDemoTimer();
    meterSink.latestLevels = null;
    meterSink.lastSeq = null;
    set({
      phase: 'idle',
      instances: [],
      activeInstanceId: null,
      snapshot: null,
      params: {},
    });
  },

  selectInstance: (instanceId: string) => {
    const st = get();
    if (st.phase === 'demo') {
      set({ activeInstanceId: instanceId });
      return;
    }
    set({ activeInstanceId: instanceId, activeInstanceMissing: false });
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
    meterSink.latestLevels = null;
    meterSink.latestSpectrum = null;
    meterSink.lastSeq = null;
    meterSink.shortId = null;
    set({ activeInstanceId: null, activeInstanceMissing: false, snapshot: null, params: {} });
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
      const displayText =
        cur.phase === 'demo' ? formatDemoDisplayText(paramId, clamped) : existing.displayText;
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
      if (request.command === 'mixcompare.selectTrack') {
        const { trackId } = request.args;
        set((cur) => {
          if (!cur.snapshot) return cur;
          return {
            snapshot: {
              ...cur.snapshot,
              state: { ...cur.snapshot.state, activeTrackId: trackId },
            },
          };
        });
      }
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
}));
