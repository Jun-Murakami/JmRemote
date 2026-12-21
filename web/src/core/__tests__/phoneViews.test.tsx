// @vitest-environment jsdom
//
// Quiet states of the phone: the empty plugin list (only "No plugins connected." in the card,
// the how-to under it), waiting for the hub (grey "Reconnecting…", no spinner) and a plugin's
// screen without a connection chip (only DEMO in Demo Mode).

import { ThemeProvider } from '@mui/material/styles';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { zeroTheme } from '../../design';
import { ControlScreen } from '../components/ControlScreen';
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
    render(<InstanceListView />);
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
    expect(container.textContent).toContain('Identify');
    expect(container.textContent).not.toMatch(/LIVE|SYNC|DEMO/);
    act(() => root.unmount());
    container.remove();
    act(() => useRemoteStore.setState({ phase: 'demo' }));
    render(<ControlScreen title="ZeroEQ">controls</ControlScreen>);
    expect(container.textContent).toContain('DEMO');
  });
});
