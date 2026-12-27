// Root of the phone UI: Zero series theme, pairing from the QR fragment, and the screen for the
// connection phase. The open instance's view comes from the product registry by pluginType.

import CssBaseline from '@mui/material/CssBaseline';
import { ThemeProvider } from '@mui/material/styles';
import { useEffect, useLayoutEffect } from 'react';
import { closeValueEntry, ValueEntryHost } from './core/components/ValueEntryBox';
import { resetPageScroll } from './core/pageScroll';
import { useRemoteStore } from './core/store/remoteStore';
import { InstanceListView } from './core/views/InstanceListView';
import { PairingView } from './core/views/PairingView';
import { zeroTheme } from './design';
import { demoInstances, resolveProductView } from './products/registry';
import { consumePairFragment } from './protocol/types';

export function App() {
  // Plugins to show: the hub's, or Demo Mode's.
  const hasPlugins = useRemoteStore((s) => s.phase === 'connected' || s.demo);
  const activeInstanceId = useRemoteStore((s) => s.activeInstanceId);
  const pluginType = useRemoteStore((s) => s.activeInstance?.pluginType);
  const connectWithPairToken = useRemoteStore((s) => s.connectWithPairToken);
  const reportInvalidPairLink = useRemoteStore((s) => s.reportInvalidPairLink);
  const resumeRememberedDevice = useRemoteStore((s) => s.resumeRememberedDevice);

  // One justified effect: reads the QR fragment once on boot and scrubs it from browser URL
  // history. Without one, a device this hub remembers connects by itself (no QR code).
  useEffect(() => {
    const parsed = consumePairFragment(window.location.hash);
    if (!parsed) {
      resumeRememberedDevice();
      return;
    }
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    if (parsed.kind === 'pair') connectWithPairToken(parsed.pairToken, parsed.hubId);
    else reportInvalidPairLink();
  }, [connectWithPairToken, reportInvalidPairLink, resumeRememberedDevice]);

  const ProductView = resolveProductView(pluginType);

  // One justified effect: a new screen (list <-> a plugin) starts with the page at the top, before
  // it is painted, even if iOS had moved the page (core/pageScroll.ts).
  useLayoutEffect(() => {
    if (hasPlugins || activeInstanceId !== undefined) resetPageScroll();
  }, [hasPlugins, activeInstanceId]);
  // A value box belongs to the screen it was opened on.
  useEffect(() => {
    if (activeInstanceId !== undefined || !hasPlugins) closeValueEntry();
  }, [hasPlugins, activeInstanceId]);

  return (
    <ThemeProvider theme={zeroTheme}>
      <CssBaseline />
      {!hasPlugins ? (
        <PairingView demoInstances={demoInstances} />
      ) : activeInstanceId ? (
        <ProductView key={activeInstanceId} />
      ) : (
        <InstanceListView demoInstances={demoInstances} />
      )}
      <ValueEntryHost />
    </ThemeProvider>
  );
}
