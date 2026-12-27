// @vitest-environment jsdom
//
// Quiet states of the phone: the empty plugin list (only "No plugins connected." in the card,
// the how-to and a grey way into Demo Mode under it), waiting for the hub (grey "Reconnecting…", no spinner; the way into Demo
// Mode) and a plugin's
// screen without a connection chip (only DEMO in Demo Mode).

import { ThemeProvider } from '@mui/material/styles';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { productIcons, zeroTheme } from '../../design';
import { ControlScreen } from '../components/ControlScreen';
import { genericDemoInstance } from '../demo/__tests__/genericDemo';
import { useRemoteStore } from '../store/remoteStore';
import { InstanceListView } from '../views/InstanceListView';
import { PairingView } from '../views/PairingView';

let container: HTMLDivElement;
let root: Root;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function render(node: React.ReactNode) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root.render(<ThemeProvider theme={zeroTheme}>{node}</ThemeProvider>));
}

describe('phone views', () => {
  it('the empty list keeps only "No plugins connected." in the card, the how-to under it', () => {
    act(() => useRemoteStore.setState({ phase: 'connected', instances: [] }));
    render(<InstanceListView demoInstances={[]} />);
    const cards = container.querySelectorAll('.MuiPaper-root');
    expect(cards).toHaveLength(1);
    expect(cards[0].textContent).toBe('No plugins connected.');
    const howTo = [...container.querySelectorAll('p')].find((p) =>
      p.textContent?.startsWith('Open a supported plugin in your DAW'),
    );
    expect(howTo).toBeDefined();
    expect(cards[0].contains(howTo as Node)).toBe(false);
    expect(getComputedStyle(howTo as Element).color).toBe('rgb(160, 160, 160)'); // text.secondary
  });

  it('the empty list has a grey Demo Mode button under the how-to; that one lasts until Exit', () => {
    const store = useRemoteStore;
    const button = (text: string) =>
      [...container.querySelectorAll('button')].find((b) => b.textContent === text);
    act(() => store.setState({ phase: 'connected', demo: false, instances: [] }));
    render(<InstanceListView demoInstances={[genericDemoInstance]} />);

    const demo = button('Try Demo Mode') as HTMLButtonElement;
    const howTo = [...container.querySelectorAll('p')].at(-1) as Element;
    expect(howTo.compareDocumentPosition(demo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(demo.className).toContain('MuiButton-outlined');
    expect(getComputedStyle(demo).color).toBe('rgb(160, 160, 160)'); // text.secondary

    act(() => demo.click());
    expect(store.getState()).toMatchObject({ phase: 'connected', demo: true });
    expect(container.textContent).toContain('DEMO');
    expect(container.textContent).toContain(genericDemoInstance.info.pluginName);
    expect(button('Try Demo Mode')).toBeUndefined();

    act(() => button('Exit')?.click());
    expect(store.getState()).toMatchObject({ phase: 'connected', demo: false, instances: [] });
    expect(container.textContent).toContain('CONNECTED');
    expect(button('Try Demo Mode')).toBeDefined();
  });

  it('a card shows the product icon, and its icon button identifies that plugin', () => {
    const info = {
      instanceId: 'i1',
      instanceShortId: 1,
      pluginType: 'zeroeq',
      pluginName: 'ZeroEQ',
      trackName: 'Vocal',
      trackColor: '',
      nickname: '',
      format: 'VST3',
      schemaHash: 'x',
    };
    const other = { ...info, instanceId: 'i2', pluginType: 'someother', pluginName: 'Other' };
    const invokeCommand = vi.fn();
    const before = useRemoteStore.getState().invokeCommand;
    act(() =>
      useRemoteStore.setState({ phase: 'connected', instances: [info, other], invokeCommand }),
    );
    render(<InstanceListView demoInstances={[]} />);
    const icons = container.querySelectorAll('img');
    expect(icons).toHaveLength(1); // a plugin without an icon gets an empty box
    expect(icons[0].getAttribute('src')).toBe(productIcons.get('zeroeq'));
    const button = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Identify ZeroEQ"]',
    );
    act(() => button?.click());
    expect(invokeCommand).toHaveBeenCalledWith({ command: 'ui.identify', args: {} }, 'i1');
    act(() => useRemoteStore.setState({ instances: [], invokeCommand: before }));
  });

  it("a synth's card shows its preset beside the name, in the primary text colour", () => {
    const synth = {
      instanceId: 'i1',
      instanceShortId: 1,
      pluginType: 'synth80',
      pluginName: 'Synth-80',
      trackName: 'Pad',
      presetName: 'Soft Pad',
      nickname: '',
      format: 'VST3',
      schemaHash: 'x',
    };
    act(() => useRemoteStore.setState({ phase: 'connected', instances: [synth] }));
    render(<InstanceListView demoInstances={[]} />);
    const textOf = (text: string) =>
      [...container.querySelectorAll('.MuiTypography-root')].find((e) => e.textContent === text);
    const name = textOf('Synth-80') as Element;
    const preset = textOf('Soft Pad')?.closest('button') as Element;
    expect(preset.parentElement).toBe(name.parentElement);
    expect(getComputedStyle(preset).color).toBe('rgb(224, 224, 224)'); // text.primary
    act(() => useRemoteStore.setState({ instances: [] }));
  });

  it('an effect has a bypass button beside Identify, in the list and in its header; a synth has none', () => {
    const effect = {
      instanceId: 'i1',
      instanceShortId: 1,
      pluginType: 'zeroeq',
      pluginName: 'ZeroEQ',
      trackName: 'Vocal',
      bypassed: false,
      nickname: '',
      format: 'VST3',
      schemaHash: 'x',
    };
    const { bypassed: _, ...synth } = { ...effect, instanceId: 'i2', pluginName: 'Synth-80' };
    act(() => useRemoteStore.setState({ phase: 'connected', instances: [effect, synth] }));
    render(<InstanceListView demoInstances={[]} />);
    const button = () =>
      container.querySelector('button[title="Bypass"]') as HTMLButtonElement | null;
    const square = () => getComputedStyle(button()?.firstElementChild as Element);
    expect(container.querySelectorAll('button[title="Bypass"]')).toHaveLength(1);
    expect(button()?.getAttribute('aria-label')).toBe('Bypass ZeroEQ');
    expect(button()?.nextElementSibling?.getAttribute('aria-label')).toBe('Identify ZeroEQ');
    expect(button()?.getAttribute('aria-pressed')).toBe('false');
    expect(square().backgroundColor).toBe('rgba(0, 0, 0, 0)');

    // On: the icon turns dark on a yellow square.
    act(() => button()?.click());
    expect(button()?.getAttribute('aria-pressed')).toBe('true');
    expect(square().backgroundColor).toBe('rgb(253, 216, 53)');
    expect(square().color).toBe('rgb(26, 26, 26)');

    act(() => root.unmount());
    container.remove();
    act(() =>
      useRemoteStore.setState({
        activeInstanceId: 'i1',
        activeInstance: { ...effect, bypassed: true },
      }),
    );
    render(<ControlScreen title="ZeroEQ">controls</ControlScreen>);
    expect(button()?.previousElementSibling?.getAttribute('aria-label')).toBe('Identify');
    expect(button()?.getAttribute('aria-pressed')).toBe('true');
    act(() => button()?.click());
    expect(button()?.getAttribute('aria-pressed')).toBe('false');
    act(() =>
      useRemoteStore.setState({ instances: [], activeInstanceId: null, activeInstance: null }),
    );
  });

  it('waiting for the hub shows grey "Reconnecting…" and no spinner', () => {
    act(() => useRemoteStore.setState({ phase: 'reconnecting' }));
    render(<PairingView demoInstances={[]} />);
    const text = [...container.querySelectorAll('p')].find(
      (p) => p.textContent === 'Reconnecting…',
    );
    expect(text).toBeDefined();
    expect(text?.className).toContain('MuiTypography-root');
    expect(getComputedStyle(text as Element).color).toBe('rgb(160, 160, 160)'); // text.secondary
    expect(container.querySelector('[role="progressbar"]')).toBeNull();
  });

  it("a plugin's screen shows no LIVE chip while connected, and DEMO in Demo Mode", () => {
    const info = {
      instanceId: 'i1',
      instanceShortId: 1,
      pluginType: 'zeroeq',
      pluginName: 'ZeroEQ',
      trackName: 'Vocal',
      trackColor: '',
      nickname: '',
      format: 'VST3',
      schemaHash: 'x',
    };
    act(() => useRemoteStore.setState({ phase: 'connected', activeInstance: info }));
    render(<ControlScreen title="ZeroEQ">controls</ControlScreen>);
    expect(container.querySelector('button[aria-label="Identify"]')).not.toBeNull();
    expect(container.textContent).not.toMatch(/LIVE|SYNC|DEMO/);
    act(() => root.unmount());
    container.remove();
    act(() => useRemoteStore.setState({ phase: 'reconnecting', demo: true }));
    render(<ControlScreen title="ZeroEQ">controls</ControlScreen>);
    expect(container.textContent).toContain('DEMO');
    act(() => useRemoteStore.setState({ demo: false, activeInstance: null }));
  });

  it('every screen before the connection has the Demo Mode button', () => {
    render(<PairingView demoInstances={[]} />);
    for (const phase of [
      'idle',
      'connecting',
      'pending_approval',
      'reconnecting',
      'fatal_auth',
    ] as const) {
      act(() => useRemoteStore.setState({ phase }));
      const buttons = [...container.querySelectorAll('button')].filter(
        (b) => b.textContent === 'Try Demo Mode',
      );
      expect(buttons, phase).toHaveLength(1);
    }
  });

  it('the list says that the hub connected during Demo Mode', () => {
    act(() =>
      useRemoteStore.setState({
        phase: 'connected',
        instances: [],
        listNotice: { kind: 'connected' },
      }),
    );
    render(<InstanceListView demoInstances={[]} />);
    expect(container.querySelector('.MuiAlert-root')?.textContent).toBe(
      'Connected to JmRemote Hub. Demo Mode has ended.',
    );
    expect(container.textContent).toContain('CONNECTED');
    expect(container.textContent).not.toContain('Exit');
    act(() => useRemoteStore.setState({ listNotice: null }));
  });
});
