import CssBaseline from '@mui/material/CssBaseline';
import { createTheme, ThemeProvider } from '@mui/material/styles';
import { useEffect } from 'react';
import { consumePairFragment } from './protocol/types';
import { useRemoteStore } from './store/remoteStore';
import { InstanceListView } from './views/InstanceListView';
import { MixCompareView } from './views/MixCompareView';
import { PairingView } from './views/PairingView';

const darkTheme = createTheme({
  palette: {
    mode: 'dark',
    primary: { main: '#4fc3f7' },
    secondary: { main: '#ffab00' },
    background: { default: '#1a2024', paper: '#252c31' },
  },
  typography: {
    fontFamily: "'Jost', system-ui, -apple-system, sans-serif",
  },
});

export function App() {
  const phase = useRemoteStore((s) => s.phase);
  const activeInstanceId = useRemoteStore((s) => s.activeInstanceId);
  const connectWithPairToken = useRemoteStore((s) => s.connectWithPairToken);

  // One justified effect: reads QR fragment once on boot and scrubs it from browser URL history.
  useEffect(() => {
    const parsed = consumePairFragment(window.location.hash);
    if (parsed) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      connectWithPairToken(parsed.pairToken);
    }
  }, [connectWithPairToken]);

  const isAuthenticated = phase === 'connected' || phase === 'demo';

  return (
    <ThemeProvider theme={darkTheme}>
      <CssBaseline />
      {!isAuthenticated ? (
        <PairingView />
      ) : activeInstanceId ? (
        <MixCompareView />
      ) : (
        <InstanceListView />
      )}
    </ThemeProvider>
  );
}
