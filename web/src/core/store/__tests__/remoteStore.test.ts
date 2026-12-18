// @vitest-environment jsdom
//
// Drives the real store over a mock WebSocket through a whole session (pairing, subscribe,
// gestures, commands, reconnect, fatal auth error) and checks that every message the app puts on
// the wire is a valid ClientToHubMessage, and that it applies the hub-to-client fixtures.

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { listFixtures, unionMembers, validate } from '../../../protocol/__tests__/protocolFixtures';
import { useRemoteStore } from '../remoteStore';

class MockWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static instances: MockWebSocket[] = [];

  readyState = MockWebSocket.CONNECTING;
  binaryType = 'blob';
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;

  constructor(readonly url: string) {
    MockWebSocket.instances.push(this);
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    this.readyState = MockWebSocket.CLOSED;
  }

  // --- test controls ---
  serverOpen() {
    this.readyState = MockWebSocket.OPEN;
    this.onopen?.();
  }

  serverSend(text: string) {
    this.onmessage?.({ data: text });
  }

  serverDrop() {
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.();
  }
}

const hubToClient = new Map(
  listFixtures('valid/hub-to-client').map((f) => [f.name.split('/').pop() ?? f.name, f.text]),
);
function fixture(file: string): string {
  const text = hubToClient.get(file);
  if (!text) throw new Error(`missing fixture valid/hub-to-client/${file}`);
  return text;
}

const PAIR_TOKEN = 'a1b2c3d4e5f60718293a4b5c6d7e8f90112233445566778899aabbccddeeff00';
const INSTANCE_ID = '6f1d2c3b-4a59-4e8d-9c7b-1a2b3c4d5e6f';
const SESSION_TOKEN = (JSON.parse(fixture('auth.ok.json')) as { payload: { sessionToken: string } })
  .payload.sessionToken;

function lastSocket(): MockWebSocket {
  const s = MockWebSocket.instances.at(-1);
  if (!s) throw new Error('no socket opened');
  return s;
}

function allSent(): Record<string, unknown>[] {
  return MockWebSocket.instances.flatMap((s) => s.sent.map((t) => JSON.parse(t)));
}

describe('remoteStore on the wire', () => {
  beforeAll(() => {
    vi.stubGlobal('WebSocket', MockWebSocket);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  });

  afterAll(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('runs a full session', () => {
    const store = useRemoteStore;

    // Pairing
    store.getState().connectWithPairToken(PAIR_TOKEN);
    let sock = lastSocket();
    expect(sock.url).toMatch(/\/client$/);
    sock.serverOpen();
    expect(JSON.parse(sock.sent[0])).toMatchObject({
      type: 'auth.hello',
      payload: { pairToken: PAIR_TOKEN },
    });

    sock.serverSend(fixture('auth.pending.json'));
    expect(store.getState()).toMatchObject({ phase: 'pending_approval', approvalCode: '482-915' });

    sock.serverSend(fixture('auth.ok.json'));
    expect(store.getState()).toMatchObject({ phase: 'connected', clientId: 'client-1' });

    vi.advanceTimersByTime(5000); // heartbeat
    sock.serverSend(fixture('sys.pong.json'));

    sock.serverSend(fixture('instances.list.json'));
    expect(store.getState().instances).toHaveLength(2);

    // Reorder: shown at once and sent to the hub; the same order again sends nothing
    const listed = store.getState().instances.map((i) => i.instanceId);
    const reversed = [...listed].reverse();
    const sentBefore = sock.sent.length;
    store.getState().reorderInstances(reversed);
    expect(store.getState().instances.map((i) => i.instanceId)).toEqual(reversed);
    expect(JSON.parse(sock.sent[sentBefore])).toMatchObject({
      type: 'instances.reorder',
      payload: { instanceIds: reversed },
    });
    store.getState().reorderInstances(reversed);
    expect(sock.sent.length).toBe(sentBefore + 1);
    store.getState().reorderInstances(listed);

    // Subscribe
    store.getState().selectInstance(INSTANCE_ID);
    sock.serverSend(fixture('instance.snapshot.full.json'));
    expect(Object.keys(store.getState().params)).toEqual([
      'SOURCE_SELECT',
      'HOST_GAIN',
      'LPF_ENABLED',
    ]);

    // Gestures, including values that must be clamped into [0, 1]
    const { beginParam, setParam, endParam } = store.getState();
    for (const value of [0.5, 1.7, -3, Number.NaN]) {
      beginParam('HOST_GAIN');
      setParam('HOST_GAIN', value);
      endParam('HOST_GAIN');
    }
    beginParam('SOURCE_SELECT');
    store.getState().flushAllGestures();

    // Commands
    const { invokeCommand } = store.getState();
    invokeCommand({ command: 'ui.identify', args: {} });
    invokeCommand({ command: 'mixcompare.selectTrack', args: { trackId: 'trk_02' } });
    invokeCommand({ command: 'mixcompare.meteringReset', args: {} });
    invokeCommand({ command: 'mixcompare.meteringReset', args: { type: 'peak' } }, INSTANCE_ID);

    // Hub → client updates are applied
    vi.advanceTimersByTime(1000); // let echo suppression from the gestures above expire
    sock.serverSend(fixture('param.update.daw.json'));
    expect(store.getState().params.LPF_ENABLED).toMatchObject({ value: 0, displayText: 'Off' });
    sock.serverSend(fixture('state.update.json'));
    sock.serverSend(fixture('command.result.json'));
    sock.serverSend('{"v":1,"type":"future.message","payload":{}}'); // unknown type: ignored
    sock.serverSend('not json');
    expect(store.getState().phase).toBe('connected');

    // Compact snapshot: values only, definitions kept from the previous snapshot
    sock.serverSend(fixture('instance.snapshot.compact.json'));
    expect(store.getState().params.HOST_GAIN).toMatchObject({
      kind: 'float',
      value: 0.85,
      displayText: '-3.9 dB',
    });

    // Connection drop → reconnect with the session token → re-subscribe
    sock.serverDrop();
    expect(store.getState().phase).toBe('reconnecting');
    vi.advanceTimersByTime(500);
    sock = lastSocket();
    sock.serverOpen();
    expect(JSON.parse(sock.sent[0])).toMatchObject({
      type: 'auth.hello',
      payload: { sessionToken: SESSION_TOKEN },
    });
    sock.serverSend(fixture('auth.ok.json'));
    expect(JSON.parse(sock.sent[1])).toMatchObject({
      type: 'instance.subscribe',
      payload: { instanceId: INSTANCE_ID },
    });

    store.getState().leaveInstance();

    // Fatal auth error
    sock.serverSend(fixture('sys.error.auth-invalid.json'));
    expect(store.getState().phase).toBe('fatal_auth');
    expect(sock.readyState).toBe(MockWebSocket.CLOSED);
  });

  it('sent only valid ClientToHubMessages', () => {
    const sent = allSent();
    expect(sent.length).toBeGreaterThan(0);
    for (const msg of sent) {
      expect(validate('ClientToHubMessage', msg).errors, JSON.stringify(msg)).toBe('');
    }
    const values = sent
      .filter((m) => m.type === 'param.set')
      .map((m) => (m.payload as { value: number }).value);
    expect(values).toEqual([0.5, 1, 0, 0]);
  });

  it('exercised every member of ClientToHubMessage', () => {
    const sent = allSent();
    const missing = unionMembers('ClientToHubMessage').filter(
      (member) => !sent.some((m) => validate(member, m).valid),
    );
    expect(missing).toEqual([]);
  });
});
