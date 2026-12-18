// @vitest-environment jsdom
//
// The phone app over a mock WebSocket: App picks the view by pluginType (product view or generic
// fallback), and the generic view's controls go through the core gesture path — param.begin →
// param.set → param.end on the wire, then echo suppression and trailing reconciliation.

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { useRemoteStore } from '../core/store/remoteStore';
import { listFixtures, validate } from '../protocol/__tests__/protocolFixtures';
import {
  type InstanceSnapshotMessage,
  type InstancesListMessage,
  type ParamUpdateMessage,
  PROTOCOL_VERSION,
} from '../protocol/types';

class MockWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static last: MockWebSocket | null = null;

  readyState = MockWebSocket.CONNECTING;
  binaryType = 'blob';
  sent: Record<string, unknown>[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;

  constructor(readonly url: string) {
    MockWebSocket.last = this;
  }

  send(data: string) {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }

  close() {
    this.readyState = MockWebSocket.CLOSED;
  }

  serverOpen() {
    this.readyState = MockWebSocket.OPEN;
    this.onopen?.();
  }

  /** Delivers one hub → client message (checked against the schema first). */
  serverSend(msg: object | string) {
    const text = typeof msg === 'string' ? msg : JSON.stringify(msg);
    expect(validate('HubToClientMessage', JSON.parse(text)).errors).toBe('');
    this.onmessage?.({ data: text });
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

const MIXCOMPARE_ID = '6f1d2c3b-4a59-4e8d-9c7b-1a2b3c4d5e6f'; // instance.snapshot.full.json
const GENERIC_ID = '1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';

const instancesList: InstancesListMessage = {
  v: PROTOCOL_VERSION,
  type: 'instances.list',
  payload: {
    instances: [
      {
        instanceId: MIXCOMPARE_ID,
        instanceShortId: 7,
        pluginType: 'mixcompare',
        pluginName: 'MixCompare',
        trackName: 'Master',
        trackColor: '#3e63dd',
        nickname: '',
        format: 'VST3',
        schemaHash: 'mixcompare-3.0.10',
      },
      {
        instanceId: GENERIC_ID,
        instanceShortId: 9,
        pluginType: 'futureverb',
        pluginName: 'FutureVerb',
        trackName: 'Vocal',
        nickname: '',
        format: 'CLAP',
        schemaHash: 'futureverb-1',
      },
      {
        // A host that tells no track name.
        instanceId: '9f8e7d6c-5b4a-4392-8170-6f5e4d3c2b1a',
        instanceShortId: 11,
        pluginType: 'mixcompare',
        pluginName: 'MixCompare',
        trackName: '',
        nickname: '',
        format: 'AU',
        schemaHash: 'mixcompare-3.0.10',
      },
    ],
  },
};

const genericSnapshot: InstanceSnapshotMessage = {
  v: PROTOCOL_VERSION,
  type: 'instance.snapshot',
  payload: {
    instanceId: GENERIC_ID,
    instanceShortId: 9,
    schemaHash: 'futureverb-1',
    compact: false,
    meterLayout: { levelFields: [], spectrumBins: 0 },
    params: [
      {
        id: 'SIZE',
        name: 'Room Size',
        kind: 'float',
        minReal: 0,
        maxReal: 100,
        defaultNorm: 0.5,
        value: 0.5,
        unit: '%',
        displayText: '50 %',
      },
      { id: 'FREEZE', name: 'Freeze', kind: 'bool', defaultNorm: 0, value: 0, displayText: 'Off' },
      {
        id: 'ALGO',
        name: 'Algorithm',
        kind: 'enum',
        defaultNorm: 0,
        value: 0,
        labels: ['Hall', 'Plate', 'Spring'],
        displayText: 'Hall',
      },
    ],
    state: {},
  },
};

function update(paramId: string, value: number, displayText: string): ParamUpdateMessage {
  return {
    v: PROTOCOL_VERSION,
    type: 'param.update',
    payload: { instanceId: GENERIC_ID, changes: [{ id: paramId, value, displayText }] },
  };
}

function button(container: HTMLElement, text: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll('button')).find(
    (b) => b.textContent?.trim() === text,
  );
  if (!found) throw new Error(`no button "${text}"`);
  return found;
}

describe('phone app', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeAll(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.stubGlobal('WebSocket', MockWebSocket);
    // jsdom has neither ResizeObserver nor a 2D canvas; the meters only need them to exist.
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    // Date too: the 150 ms echo-suppression window is measured with Date.now().
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterAll(() => {
    act(() => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('opens the generic view for a pluginType without a product view', () => {
    act(() => root.render(<App />));
    const store = useRemoteStore.getState();
    act(() => store.connectWithPairToken('ab'.repeat(32)));
    const sock = MockWebSocket.last;
    if (!sock) throw new Error('no socket');
    act(() => {
      sock.serverOpen();
      sock.serverSend(fixture('auth.ok.json'));
      sock.serverSend(instancesList);
    });
    // The plugin names the card; the DAW track and the format go under it.
    expect(container.textContent).toContain('Master');
    expect(container.textContent).toContain('Master · VST3');
    expect(container.textContent).toContain('Vocal · CLAP');
    // No track name: said so, with the short id; never the long instance id.
    expect(container.textContent).toContain('(No Track Name #11)');
    expect(container.textContent).not.toContain('9f8e7d6c-5b4a-4392-8170-6f5e4d3c2b1a');

    act(() => useRemoteStore.getState().selectInstance(GENERIC_ID));
    act(() => sock.serverSend(genericSnapshot));

    // float → fader with displayText, bool → toggle, enum → one button per label
    expect(container.textContent).toContain('Room Size');
    expect(container.textContent).toContain('50 %');
    expect(button(container, 'Off')).toBeDefined();
    for (const label of ['Hall', 'Plate', 'Spring']) expect(button(container, label)).toBeDefined();
    expect(container.textContent).not.toContain('HOST (DAW)');
    // The control screen header says which track this instance sits on.
    expect(container.textContent).toContain('Vocal');
  });

  it('follows a track rename while the control screen is open', () => {
    const sock = MockWebSocket.last;
    if (!sock) throw new Error('no socket');
    const renamed: InstancesListMessage = structuredClone(instancesList);
    renamed.payload.instances[1].trackName = 'Lead Vocal';
    act(() => sock.serverSend(renamed));
    expect(container.textContent).toContain('Lead Vocal');
  });

  it('sends begin → set → end for a choice and a toggle', () => {
    const sock = MockWebSocket.last;
    if (!sock) throw new Error('no socket');
    sock.sent.length = 0;

    act(() => button(container, 'Plate').click());
    act(() => button(container, 'Off').click());

    expect(sock.sent.map((m) => [m.type, m.payload])).toEqual([
      ['param.begin', { instanceId: GENERIC_ID, paramId: 'ALGO' }],
      ['param.set', { instanceId: GENERIC_ID, paramId: 'ALGO', value: 0.5 }],
      ['param.end', { instanceId: GENERIC_ID, paramId: 'ALGO' }],
      ['param.begin', { instanceId: GENERIC_ID, paramId: 'FREEZE' }],
      ['param.set', { instanceId: GENERIC_ID, paramId: 'FREEZE', value: 1 }],
      ['param.end', { instanceId: GENERIC_ID, paramId: 'FREEZE' }],
    ]);
    for (const msg of sock.sent) expect(validate('ClientToHubMessage', msg).errors).toBe('');
    expect(useRemoteStore.getState().params.ALGO.value).toBe(0.5);
  });

  it('suppresses the echo for 150 ms, shows displayText at once, then reconciles', () => {
    const sock = MockWebSocket.last;
    if (!sock) throw new Error('no socket');

    // A DAW-side change arrives right after the user's gesture ended.
    act(() => sock.serverSend(update('ALGO', 1, 'Spring')));
    expect(useRemoteStore.getState().params.ALGO).toMatchObject({
      value: 0.5,
      displayText: 'Spring',
    });

    act(() => vi.advanceTimersByTime(200));
    expect(useRemoteStore.getState().params.ALGO.value).toBe(1);
    expect(button(container, 'Spring').className).toContain('MuiButton-contained');
  });

  it('opens the product view for a registered pluginType', () => {
    const sock = MockWebSocket.last;
    if (!sock) throw new Error('no socket');
    act(() => useRemoteStore.getState().leaveInstance());
    expect(sock.sent.at(-1)).toMatchObject({
      type: 'instance.unsubscribe',
      payload: { instanceId: GENERIC_ID },
    });

    act(() => useRemoteStore.getState().selectInstance(MIXCOMPARE_ID));
    act(() => sock.serverSend(fixture('instance.snapshot.full.json')));
    // The plugin window's blocks: playlist, transport, meter mode, low pass filter.
    expect(container.textContent).toContain('Reference_A');
    expect(container.textContent).toContain('Sync to Host');
    expect(container.textContent).toContain('Low Pass Filter');
    expect(container.querySelector('img[alt="HOST (DAW)"]')).not.toBeNull();
  });
});
