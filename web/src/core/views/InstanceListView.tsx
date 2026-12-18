import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { ProductHeader } from '../../design';
import { StatusChip } from '../components/StatusChip';
import { instanceLabel } from '../instanceLabel';
import { useRemoteStore } from '../store/remoteStore';

export function InstanceListView() {
  const phase = useRemoteStore((s) => s.phase);
  const instances = useRemoteStore((s) => s.instances);
  const selectInstance = useRemoteStore((s) => s.selectInstance);
  const invokeCommand = useRemoteStore((s) => s.invokeCommand);
  const exitDemoMode = useRemoteStore((s) => s.exitDemoMode);
  const demo = phase === 'demo';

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
      <Box sx={{ mb: 2 }}>
        <ProductHeader
          name="JmRemote — Plugins"
          right={
            <Stack direction="row" spacing={1} alignItems="center">
              <StatusChip label={demo ? 'DEMO' : 'CONNECTED'} demo={demo} />
              {demo && (
                <Button size="small" variant="outlined" onClick={exitDemoMode}>
                  Exit
                </Button>
              )}
            </Stack>
          }
        />
      </Box>

      <Box sx={{ flex: 1, overflowY: 'auto' }}>
        {instances.length === 0 ? (
          <Paper elevation={2} sx={{ p: 3, textAlign: 'center', borderRadius: 2 }}>
            <Typography variant="body2" color="text.secondary">
              No plugins connected. Open a supported plugin in your DAW and turn its Remote button
              on (it turns on by itself while JmRemote Hub is running).
            </Typography>
          </Paper>
        ) : (
          <Stack spacing={1.5}>
            {instances.map((inst) => {
              const label = instanceLabel(inst);
              return (
                <Paper
                  key={inst.instanceId}
                  elevation={2}
                  sx={{
                    p: 2,
                    borderRadius: 2,
                    // DAW track colour as a stripe on the left (kept transparent without one, so
                    // every card lines up).
                    borderLeft: '4px solid',
                    borderLeftColor: label.trackColor ?? 'transparent',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 1.5,
                  }}
                >
                  <Box
                    onClick={() => selectInstance(inst.instanceId)}
                    sx={{ flex: 1, minWidth: 0, cursor: 'pointer', touchAction: 'manipulation' }}
                  >
                    <Typography variant="subtitle1" noWrap sx={{ fontWeight: 700 }}>
                      {label.pluginName}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" noWrap component="div">
                      <Box
                        component="span"
                        sx={label.placeholder ? { fontStyle: 'italic' } : undefined}
                      >
                        {label.track}
                      </Box>
                      {label.format && ` · ${label.format}`}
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
                      sx={{ fontWeight: 700, touchAction: 'manipulation' }}
                    >
                      Open
                    </Button>
                  </Stack>
                </Paper>
              );
            })}
          </Stack>
        )}
      </Box>
    </Box>
  );
}
