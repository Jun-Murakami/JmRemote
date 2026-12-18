// Root of the phone UI: Zero series theme, pairing from the QR fragment, and the screen for the
// connection phase. The open instance's view comes from the product registry by pluginType.

import CssBaseline from '@mui/material/CssBaseline';
import { ThemeProvider } from '@mui/material/styles';
import { useEffect } from 'react';
import { useRemoteStore } from './core/store/remoteStore';
import { InstanceListView } from './core/views/InstanceListView';
import { PairingView } from './core/views/PairingView';
import { zeroTheme } from './design';
import { demoInstances, resolveProductView } from './products/registry';
import { consumePairFragment } from './protocol/types';

export function App() {
  const phase = useRemoteStore((s) => s.phase);
  const activeInstanceId = useRemoteStore((s) => s.activeInstanceId);
  const pluginType = useRemoteStore((s) => s.activeInstance?.pluginType);
  const connectWithPairToken = useRemoteStore((s) => s.connectWithPairToken);
  const reportInvalidPairLink = useRemoteStore((s) => s.reportInvalidPairLink);

  // One justified effect: reads QR fragment once on boot and scrubs it from browser URL history.
  useEffect(() => {
    const parsed = consumePairFragment(window.location.hash);
    if (!parsed) return;
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    if (parsed.kind === 'pair') connectWithPairToken(parsed.pairToken);
    else reportInvalidPairLink();
  }, [connectWithPairToken, reportInvalidPairLink]);

  const isAuthenticated = phase === 'connected' || phase === 'demo';
  const ProductView = resolveProductView(pluginType);

  return (
    <ThemeProvider theme={zeroTheme}>
      <CssBaseline />
      {!isAuthenticated ? (
        <PairingView demoInstances={demoInstances} />
      ) : activeInstanceId ? (
        <ProductView key={activeInstanceId} />
      ) : (
        <InstanceListView />
      )}
    </ThemeProvider>
  );
}
