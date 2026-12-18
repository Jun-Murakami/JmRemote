import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useRemoteStore } from '../store/remoteStore';

export function InstanceListView() {
  const phase = useRemoteStore((s) => s.phase);
  const instances = useRemoteStore((s) => s.instances);
  const selectInstance = useRemoteStore((s) => s.selectInstance);
  const invokeCommand = useRemoteStore((s) => s.invokeCommand);
  const exitDemoMode = useRemoteStore((s) => s.exitDemoMode);

  return (
    <Box
      sx={{
        height: '100dvh',
        display: 'flex',
        flexDirection: 'column',
        p: 2,
        pt: 'max(16px, env(safe-area-inset-top))',
        pb: 'max(16px, env(safe-area-inset-bottom))',
      }}
    >
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
        <Typography variant="h6" sx={{ color: '#4fc3f7', fontWeight: 700 }}>
          JmRemote — プラグイン一覧
        </Typography>
        <Stack direction="row" spacing={1} alignItems="center">
          <Chip
            size="small"
            label={phase === 'demo' ? 'DEMO' : 'CONNECTED'}
            sx={{
              bgcolor: phase === 'demo' ? '#ffab00' : '#2e7d32',
              color: phase === 'demo' ? '#14191c' : '#fff',
              fontWeight: 700,
            }}
          />
          {phase === 'demo' && (
            <Button size="small" variant="outlined" onClick={exitDemoMode}>
              終了
            </Button>
          )}
        </Stack>
      </Box>

      <Box sx={{ flex: 1, overflowY: 'auto' }}>
        {instances.length === 0 ? (
          <Paper sx={{ p: 3, bgcolor: '#252c31', textAlign: 'center', borderRadius: 2 }}>
            <Typography variant="body2" sx={{ color: '#90a4ae' }}>
              接続中のプラグインがありません。DAW で対応プラグインの Remote を ON にしてください。
            </Typography>
          </Paper>
        ) : (
          <Stack spacing={1.5}>
            {instances.map((inst) => (
              <Paper
                key={inst.instanceId}
                sx={{
                  p: 2,
                  bgcolor: '#252c31',
                  borderRadius: 2,
                  border: '1px solid #333e45',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 1.5,
                }}
              >
                <Box
                  onClick={() => selectInstance(inst.instanceId)}
                  sx={{ flex: 1, cursor: 'pointer', touchAction: 'manipulation' }}
                >
                  <Typography variant="subtitle1" sx={{ fontWeight: 700, color: '#e6eef2' }}>
                    {inst.pluginName}
                  </Typography>
                  <Typography variant="caption" sx={{ color: '#90a4ae' }}>
                    {inst.nickname || inst.trackName || inst.instanceId} ・ {inst.format}
                  </Typography>
                </Box>
                <Stack direction="row" spacing={1}>
                  <Button
                    size="small"
                    variant="outlined"
                    onClick={() =>
                      invokeCommand({ command: 'ui.identify', args: {} }, inst.instanceId)
                    }
                    sx={{ minWidth: 72, touchAction: 'manipulation' }}
                  >
                    Identify
                  </Button>
                  <Button
                    size="small"
                    variant="contained"
                    onClick={() => selectInstance(inst.instanceId)}
                    sx={{ bgcolor: '#4fc3f7', color: '#0c1317', fontWeight: 700, touchAction: 'manipulation' }}
                  >
                    開く
                  </Button>
                </Stack>
              </Paper>
            ))}
          </Stack>
        )}
      </Box>
    </Box>
  );
}
