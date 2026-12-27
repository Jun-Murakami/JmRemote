// @vitest-environment jsdom
//
// Drives the real store over a mock WebSocket through a whole session (pairing, subscribe,
// gestures, commands, reconnect, fatal auth error) and checks that every message the app puts on
// the wire is a valid ClientToHubMessage, and that it applies the hub-to-client fixtures.

import * as ed from '@noble/ed25519';
import { hexToBytes } from '@noble/hashes/utils.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { listFixtures, unionMembers, validate } from '../../../protocol/__tests__/protocolFixtures';
import { genericDemoInstance } from '../../demo/__tests__/genericDemo';
import { authMessage, loadStoredDevice, pairingCode } from '../../deviceAuth';
import { instanceLabel } from '../../instanceLabel';
import { CLOSED_GRACE_MS, RECONNECT_GRACE_MS, useRemoteStore } from '../remoteStore';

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
const PENDING_NONCE = (
  JSON.parse(fixture('auth.pending.device.json')) as { payload: { hubNonce: string } }
).payload.hubNonce;
const CHALLENGE = (JSON.parse(fixture('auth.challenge.json')) as { payload: { challenge: string } })
  .payload.challenge;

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
    expect(sock.sent).toHaveLength(0); // waits for the hub's challenge
    sock.serverSend(fixture('auth.challenge.json'));
    const hello = JSON.parse(sock.sent[0]);
    expect(hello).toMatchObject({ type: 'auth.hello', payload: { pairToken: PAIR_TOKEN } });
    const publicKey: string = hello.payload.devicePublicKey;
    expect(publicKey).toMatch(/^[0-9a-f]{64}$/);

    // The phone shows the code it computes itself from the revealed nonce and its own key.
    sock.serverSend(fixture('auth.pending.device.json'));
    expect(store.getState()).toMatchObject({
      phase: 'pending_approval',
      approvalCode: pairingCode(PENDING_NONCE, publicKey),
    });

    sock.serverSend(fixture('auth.ok.json'));
    expect(store.getState()).toMatchObject({ phase: 'connected', clientId: 'client-1' });

    vi.advanceTimersByTime(5000); // heartbeat
    sock.serverSend(fixture('sys.pong.json'));

    sock.serverSend(fixture('instances.list.json'));
    expect(store.getState().instances).toHaveLength(3);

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

    // Bypass from the list, without opening the plugin: one whole gesture, shown at once. Nothing
    // for a plugin that has no bypass (the synth) or is in that state already.
    const { setBypassed } = store.getState();
    const bypassStates = () => store.getState().instances.map((i) => i.bypassed);
    expect(bypassStates()).toEqual([false, true, undefined]);
    const beforeBypass = sock.sent.length;
    setBypassed(INSTANCE_ID, true);
    setBypassed(INSTANCE_ID, true);
    setBypassed(listed[2], true);
    expect(bypassStates()).toEqual([true, true, undefined]);
    const target = { instanceId: INSTANCE_ID, paramId: 'BYPASS' };
    expect(sock.sent.slice(beforeBypass).map((t) => JSON.parse(t))).toMatchObject([
      { type: 'param.begin', payload: target },
      { type: 'param.set', payload: { ...target, value: 1 } },
      { type: 'param.end', payload: target },
    ]);
    sock.serverSend(fixture('instances.list.json')); // put back in the DAW
    expect(bypassStates()).toEqual([false, true, undefined]);

    // Subscribe
    store.getState().selectInstance(INSTANCE_ID);
    sock.serverSend(fixture('instance.snapshot.full.json'));
    expect(Object.keys(store.getState().params)).toEqual([
      'SOURCE_SELECT',
      'HOST_GAIN',
      'LPF_ENABLED',
    ]);
    setBypassed(INSTANCE_ID, true); // the open plugin: its header follows
    expect(store.getState().activeInstance?.bypassed).toBe(true);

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
    sock.serverSend(fixture('auth.challenge.json'));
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

  it('remembers an approved device and reconnects it with a signature', () => {
    const store = useRemoteStore;
    window.localStorage.clear();
    const okDevice = JSON.parse(fixture('auth.ok.device.json')) as {
      payload: { hubId: string; deviceId: string };
    };

    store.getState().connectWithPairToken(PAIR_TOKEN, okDevice.payload.hubId);
    let sock = lastSocket();
    sock.serverOpen();
    sock.serverSend(fixture('auth.challenge.json'));
    const publicKey: string = JSON.parse(sock.sent[0]).payload.devicePublicKey;
    sock.serverSend(fixture('auth.pending.device.json'));
    sock.serverSend(fixture('auth.ok.device.json'));
    expect(store.getState().phase).toBe('connected');
    const stored = loadStoredDevice();
    expect(stored).toMatchObject({
      hubId: okDevice.payload.hubId,
      deviceId: okDevice.payload.deviceId,
    });

    // Reconnect: no token on the wire, a signature over this connection's challenge.
    sock.serverDrop();
    vi.advanceTimersByTime(5000);
    sock = lastSocket();
    sock.serverOpen();
    sock.serverSend(fixture('auth.challenge.json'));
    const hello = JSON.parse(sock.sent[0]);
    expect(hello.payload.sessionToken).toBeUndefined();
    expect(hello.payload.deviceId).toBe(okDevice.payload.deviceId);
    const signed = authMessage(okDevice.payload.hubId, okDevice.payload.deviceId, CHALLENGE);
    expect(
      ed.verify(hexToBytes(hello.payload.deviceSignature), signed, hexToBytes(publicKey)),
    ).toBe(true);

    // The PC forgot it: the key is dropped and the QR code is needed again.
    sock.serverSend(fixture('sys.error.auth-invalid.json'));
    expect(store.getState().phase).toBe('fatal_auth');
    expect(store.getState().errorMessage).toMatch(/no longer remembered/);
    expect(loadStoredDevice()).toBeNull();
  });

  it('a page opened later connects as the remembered device', () => {
    const store = useRemoteStore;
    window.localStorage.clear();
    expect(store.getState().resumeRememberedDevice()).toBe(false);

    const okDevice = JSON.parse(fixture('auth.ok.device.json')) as {
      payload: { hubId: string; deviceId: string };
    };
    store.getState().connectWithPairToken(PAIR_TOKEN, okDevice.payload.hubId);
    let sock = lastSocket();
    sock.serverOpen();
    sock.serverSend(fixture('auth.challenge.json'));
    sock.serverSend(fixture('auth.pending.device.json'));
    sock.serverSend(fixture('auth.ok.device.json'));

    expect(store.getState().resumeRememberedDevice()).toBe(true);
    sock = lastSocket();
    sock.serverOpen();
    sock.serverSend(fixture('auth.challenge.json'));
    expect(JSON.parse(sock.sent[0]).payload.deviceId).toBe(okDevice.payload.deviceId);
    sock.serverSend(fixture('auth.ok.device.json'));
    expect(store.getState().phase).toBe('connected');
  });

  it('pairs with the typed code (Home Screen apps cannot scan)', () => {
    const store = useRemoteStore;
    window.localStorage.clear();
    store.getState().connectWithPairCode('4F7K9QX2');
    const sock = lastSocket();
    sock.serverOpen();
    sock.serverSend(fixture('auth.challenge.json'));
    const hello = JSON.parse(sock.sent[0]);
    expect(hello.payload).toMatchObject({ pairCode: '4F7K9QX2' });
    expect(hello.payload.pairToken).toBeUndefined();
    expect(hello.payload.devicePublicKey).toMatch(/^[0-9a-f]{64}$/);
    sock.serverSend(fixture('auth.pending.device.json'));
    expect(store.getState().approvalCode).toBe(
      pairingCode(PENDING_NONCE, hello.payload.devicePublicKey),
    );
    sock.serverSend(fixture('auth.ok.device.json'));
    expect(loadStoredDevice()).not.toBeNull();
    sock.serverDrop();
    store.getState().leaveInstance();
  });

  it('stops pairing when the revealed nonce does not match the commitment', () => {
    const store = useRemoteStore;
    store.getState().connectWithPairToken(PAIR_TOKEN);
    const sock = lastSocket();
    sock.serverOpen();
    const challenge = JSON.parse(fixture('auth.challenge.json'));
    challenge.payload.pairCommitment = '0'.repeat(64);
    sock.serverSend(JSON.stringify(challenge));
    sock.serverSend(fixture('auth.pending.device.json'));
    expect(store.getState().phase).toBe('fatal_auth');
    expect(store.getState().approvalCode).toBeNull();
    expect(store.getState().errorMessage).toMatch(/could not be verified/);
    expect(sock.readyState).toBe(MockWebSocket.CLOSED);
  });

  it('goes back to the list when the open plugin is closed, and says so there', () => {
    const store = useRemoteStore;
    let now = 1_000_000;
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => now);
    try {
      const fullList = fixture('instances.list.json');
      const parsed = JSON.parse(fullList) as {
        payload: { instances: { instanceId: string }[] };
      };
      const withoutOpen = JSON.stringify({
        ...parsed,
        payload: {
          ...parsed.payload,
          instances: parsed.payload.instances.filter((i) => i.instanceId !== INSTANCE_ID),
        },
      });

      store.getState().connectWithPairToken(PAIR_TOKEN);
      let sock = lastSocket();
      sock.serverOpen();
      sock.serverSend(fixture('auth.challenge.json'));
      sock.serverSend(fixture('auth.pending.device.json'));
      sock.serverSend(fixture('auth.ok.json'));
      sock.serverSend(fullList);
      store.getState().selectInstance(INSTANCE_ID);
      const info = store.getState().activeInstance;
      expect(info).not.toBeNull();
      now += RECONNECT_GRACE_MS + 1000; // long after the connection

      // Gone and back within the grace: the screen stays.
      sock.serverSend(withoutOpen);
      expect(store.getState()).toMatchObject({ activeInstanceMissing: true, listNotice: null });
      vi.advanceTimersByTime(CLOSED_GRACE_MS / 2);
      sock.serverSend(fullList);
      vi.advanceTimersByTime(CLOSED_GRACE_MS * 2);
      expect(store.getState()).toMatchObject({
        activeInstanceId: INSTANCE_ID,
        activeInstanceMissing: false,
      });

      // Closed: back to the list after the grace, with the notice, and unsubscribed.
      sock.serverSend(withoutOpen);
      vi.advanceTimersByTime(CLOSED_GRACE_MS);
      const label = instanceLabel(info as NonNullable<typeof info>);
      expect(store.getState()).toMatchObject({
        activeInstanceId: null,
        activeInstanceMissing: false,
        listNotice: { kind: 'closed', pluginName: label.pluginName, track: label.track },
      });
      expect(JSON.parse(sock.sent.at(-1) as string)).toMatchObject({
        type: 'instance.unsubscribe',
        payload: { instanceId: INSTANCE_ID },
      });
      store.getState().dismissListNotice();
      expect(store.getState().listNotice).toBeNull();

      // Right after a reconnect the plugins may still be reconnecting: wait the longer grace.
      sock.serverSend(fullList);
      store.getState().selectInstance(INSTANCE_ID, { presets: true });
      expect(store.getState().startInPresets).toBe(true);
      sock.serverDrop();
      // The view is mounted again after the reconnect: in the editor, not in the browser.
      expect(store.getState().startInPresets).toBe(false);
      vi.advanceTimersByTime(500);
      sock = lastSocket();
      sock.serverOpen();
      sock.serverSend(fixture('auth.challenge.json'));
      sock.serverSend(fixture('auth.ok.json'));
      sock.serverSend(withoutOpen);
      vi.advanceTimersByTime(CLOSED_GRACE_MS * 2);
      expect(store.getState().activeInstanceId).toBe(INSTANCE_ID);
      vi.advanceTimersByTime(RECONNECT_GRACE_MS);
      expect(store.getState().activeInstanceId).toBeNull();
      expect(store.getState().listNotice).not.toBeNull();

      // Opening a plugin clears the notice.
      sock.serverSend(fullList);
      store.getState().selectInstance(INSTANCE_ID);
      expect(store.getState().listNotice).toBeNull();
      store.getState().leaveInstance();
    } finally {
      clock.mockRestore();
    }
  });

  it('goes on connecting behind Demo Mode and ends it when the hub answers', () => {
    const store = useRemoteStore;
    const generic = genericDemoInstance.info.instanceId;
    store.getState().connectWithPairToken(PAIR_TOKEN);
    let sock = lastSocket();
    sock.serverOpen();
    sock.serverSend(fixture('auth.challenge.json'));

    // Entered while the phone waits for approval, with a plugin open when the PC approves it.
    store.getState().enterDemoMode([genericDemoInstance]);
    sock.serverSend(fixture('auth.pending.device.json'));
    expect(store.getState()).toMatchObject({ demo: true, phase: 'pending_approval' });
    expect(sock.readyState).toBe(MockWebSocket.OPEN);
    store.getState().selectInstance(generic);
    store.getState().beginParam('DRIVE');
    store.getState().setParam('DRIVE', 0.75);
    const sentBefore = sock.sent.length;
    sock.serverSend(fixture('auth.ok.json'));
    expect(store.getState()).toMatchObject({
      demo: false,
      phase: 'connected',
      instances: [],
      activeInstanceId: null,
      params: {},
      listNotice: { kind: 'connected' },
    });
    sock.serverSend(fixture('instances.list.json'));
    const hubIds = store.getState().instances.map((i) => i.instanceId);
    expect(hubIds).toContain(INSTANCE_ID);
    expect(hubIds).not.toContain(generic);
    // Nothing about the simulated plugin reaches the hub (no subscribe, no gesture).
    store.getState().endParam('DRIVE');
    expect(sock.sent).toHaveLength(sentBefore);
    store.getState().selectInstance(INSTANCE_ID);
    expect(store.getState().listNotice).toBeNull();

    // The hub goes away with a plugin open: Demo Mode runs while the phone keeps trying.
    sock.serverDrop();
    store.getState().enterDemoMode([genericDemoInstance]);
    store.getState().selectInstance(generic);
    vi.advanceTimersByTime(500);
    expect(lastSocket()).not.toBe(sock);
    lastSocket().serverDrop();
    expect(store.getState()).toMatchObject({
      demo: true,
      phase: 'reconnecting',
      activeInstanceId: generic,
    });

    // Leaving it by hand goes back to the waiting screen.
    store.getState().exitDemoMode();
    expect(store.getState()).toMatchObject({ demo: false, phase: 'reconnecting', instances: [] });

    store.getState().enterDemoMode([genericDemoInstance]);
    vi.advanceTimersByTime(1000);
    sock = lastSocket();
    sock.serverOpen();
    sock.serverSend(fixture('auth.challenge.json'));
    sock.serverSend(fixture('auth.ok.json'));
    expect(store.getState()).toMatchObject({
      demo: false,
      phase: 'connected',
      listNotice: { kind: 'connected' },
    });
    expect(sock.sent.map((t) => JSON.parse(t).type)).toEqual(['auth.hello']);
    store.getState().dismissListNotice();
  });

  it('Demo Mode started while connected lasts until it is left, and sends nothing', () => {
    const store = useRemoteStore;
    const { enterDemoMode, exitDemoMode, selectInstance } = store.getState();
    const generic = genericDemoInstance.info.instanceId;
    const hubList = fixture('instances.list.json');
    const emptyList = fixture('instances.list.empty.json');
    const connect = () => {
      const sock = lastSocket();
      sock.serverOpen();
      sock.serverSend(fixture('auth.challenge.json'));
      sock.serverSend(fixture('auth.ok.json'));
      return sock;
    };
    store.getState().connectWithPairToken(PAIR_TOKEN);
    let sock = connect();
    sock.serverSend(emptyList);

    // The pairing screen's button came too late: the hub's list is on screen.
    enterDemoMode([genericDemoInstance]);
    expect(store.getState().demo).toBe(false);

    enterDemoMode([genericDemoInstance], { untilExit: true });
    expect(store.getState()).toMatchObject({ demo: true, phase: 'connected' });
    const sentBefore = sock.sent.length;
    selectInstance(generic);
    store.getState().beginParam('DRIVE');
    store.getState().setParam('DRIVE', 0.75);
    store.getState().flushAllGestures();
    store.getState().beginParam('DRIVE');
    store.getState().endParam('DRIVE');
    store.getState().invokeCommand({ command: 'ui.identify', args: {} });
    expect(store.getState().params.DRIVE.value).toBe(0.75);

    // Plugins appear, and the open simulated one is not in the hub's list: nothing changes.
    sock.serverSend(hubList);
    sock.serverSend(fixture('instance.snapshot.full.json'));
    vi.advanceTimersByTime(CLOSED_GRACE_MS + RECONNECT_GRACE_MS);
    expect(store.getState()).toMatchObject({
      demo: true,
      activeInstanceId: generic,
      activeInstanceMissing: false,
      listNotice: null,
    });
    store.getState().leaveInstance();
    expect(store.getState().instances.map((i) => i.instanceId)).toEqual([generic]);
    const sentTypes = sock.sent.slice(sentBefore).map((t) => JSON.parse(t).type);
    expect(new Set(sentTypes)).toEqual(new Set(['sys.ping']));

    // The hub goes away and comes back.
    sock.serverDrop();
    expect(store.getState()).toMatchObject({ demo: true, phase: 'reconnecting' });
    vi.advanceTimersByTime(500);
    sock = connect();
    expect(store.getState()).toMatchObject({ demo: true, phase: 'connected', listNotice: null });
    sock.serverSend(hubList);
    expect(store.getState().instances.map((i) => i.instanceId)).toEqual([generic]);

    // Left by hand: the hub's plugins as they are now, and they work.
    exitDemoMode();
    expect(store.getState()).toMatchObject({ demo: false, phase: 'connected' });
    expect(store.getState().instances).toHaveLength(3);
    selectInstance(INSTANCE_ID);
    expect(JSON.parse(sock.sent.at(-1) ?? '')).toMatchObject({
      type: 'instance.subscribe',
      payload: { instanceId: INSTANCE_ID },
    });
    store.getState().leaveInstance();

    // The next one from the pairing screen ends by itself again.
    sock.serverDrop();
    enterDemoMode([genericDemoInstance]);
    vi.advanceTimersByTime(500);
    connect();
    expect(store.getState()).toMatchObject({ demo: false, listNotice: { kind: 'connected' } });
    store.getState().dismissListNotice();
  });

  it('shows why the connection ended once Demo Mode is left', () => {
    const store = useRemoteStore;
    store.getState().connectWithPairToken(PAIR_TOKEN);
    const sock = lastSocket();
    sock.serverOpen();
    store.getState().enterDemoMode([genericDemoInstance]);
    sock.serverSend(
      JSON.stringify({
        v: 1,
        type: 'sys.error',
        payload: { code: 'AUTH_REJECTED', message: 'rejected' },
      }),
    );
    expect(store.getState().demo).toBe(true);
    store.getState().exitDemoMode();
    expect(store.getState().phase).toBe('fatal_auth');
    expect(store.getState().errorMessage).not.toBeNull();
  });

  it("waits for a command's result (the value box asks the plugin to read text)", async () => {
    const store = useRemoteStore;
    store.getState().connectWithPairToken(PAIR_TOKEN);
    let sock = lastSocket();
    sock.serverOpen();
    sock.serverSend(fixture('auth.challenge.json'));
    sock.serverSend(fixture('auth.pending.device.json'));
    sock.serverSend(fixture('auth.ok.json'));
    sock.serverSend(fixture('instances.list.json'));
    store.getState().selectInstance(INSTANCE_ID);
    const ask = () =>
      store.getState().requestCommand({
        command: 'param.parseText',
        args: { paramId: 'MASTER_VOLUME', text: '-6 dB' },
      });
    const lastInvokeId = () => {
      const msg = JSON.parse(sock.sent.at(-1) as string) as { type: string; id: string };
      expect(msg.type).toBe('command.invoke');
      return msg.id;
    };

    // Answered.
    const answered = ask();
    const id = lastInvokeId();
    sock.serverSend(
      JSON.stringify({
        v: 1,
        type: 'command.result',
        id,
        payload: { ok: true, data: { value: 0.8 } },
      }),
    );
    expect(await answered).toEqual({ ok: true, data: { value: 0.8 } });

    // Refused by the plugin.
    const refused = ask();
    sock.serverSend(
      JSON.stringify({
        v: 1,
        type: 'command.result',
        id: lastInvokeId(),
        payload: { ok: false, error: 'INVALID_PAYLOAD' },
      }),
    );
    expect(await refused).toEqual({ ok: false, error: 'INVALID_PAYLOAD', data: undefined });

    // No answer.
    const silent = ask();
    vi.advanceTimersByTime(5000);
    expect(await silent).toEqual({ ok: false, error: 'TIMEOUT' });

    // The connection drops while waiting.
    const dropped = ask();
    sock.serverDrop();
    expect(await dropped).toEqual({ ok: false, error: 'DISCONNECTED' });
    vi.advanceTimersByTime(500);
    sock = lastSocket();
    sock.serverOpen();
    sock.serverSend(fixture('auth.challenge.json'));
    sock.serverSend(fixture('auth.ok.json'));
    store.getState().leaveInstance();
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
    expect(values).toEqual([1, 1, 0.5, 1, 0, 0]); // the two bypasses, then the gain
  });

  it('exercised every member of ClientToHubMessage', () => {
    const sent = allSent();
    const missing = unionMembers('ClientToHubMessage').filter(
      (member) => !sent.some((m) => validate(member, m).valid),
    );
    expect(missing).toEqual([]);
  });
});
