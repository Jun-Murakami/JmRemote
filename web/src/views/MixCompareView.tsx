import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { LevelMeterCanvas } from '../components/LevelMeterCanvas';
import { TouchFader } from '../components/TouchFader';
import { readMixCompareState } from '../protocol/mixCompareState';
import { useRemoteStore } from '../store/remoteStore';

export function MixCompareView() {
  const phase = useRemoteStore((s) => s.phase);
  const snapshot = useRemoteStore((s) => s.snapshot);
  const params = useRemoteStore((s) => s.params);
  const missing = useRemoteStore((s) => s.activeInstanceMissing);
  const leaveInstance = useRemoteStore((s) => s.leaveInstance);
  const beginParam = useRemoteStore((s) => s.beginParam);
  const setParam = useRemoteStore((s) => s.setParam);
  const endParam = useRemoteStore((s) => s.endParam);
  const invokeCommand = useRemoteStore((s) => s.invokeCommand);

  const isWav = (params.SOURCE_SELECT?.value ?? 0) >= 0.5;
  const isPlaying = (params.TRANSPORT_PLAYING?.value ?? 0) >= 0.5;
  const isLoop = (params.TRANSPORT_LOOP_ENABLED?.value ?? 0) >= 0.5;
  const lpfOn = (params.LPF_ENABLED?.value ?? 0) >= 0.5;

  const hostGain = params.HOST_GAIN;
  const wavGain = params.PLAYLIST_GAIN;
  const seekParam = params.TRANSPORT_SEEK_NORM;
  const lpfFreq = params.LPF_FREQ;

  const { playlist, activeTrackId } = readMixCompareState(snapshot?.state);

  const toggleBoolParam = (paramId: string, nextVal: boolean) => {
    if (missing) return;
    beginParam(paramId);
    setParam(paramId, nextVal ? 1 : 0);
    endParam(paramId);
  };

  return (
    <Box
      sx={{
        height: '100dvh',
        display: 'flex',
        flexDirection: 'column',
        p: 1.5,
        pt: 'max(12px, env(safe-area-inset-top))',
        pb: 'max(12px, env(safe-area-inset-bottom))',
        gap: 1.25,
        overflow: 'hidden',
      }}
    >
      {/* Header */}
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Button size="small" variant="outlined" onClick={leaveInstance} sx={{ touchAction: 'manipulation' }}>
          ← 一覧
        </Button>
        <Typography variant="subtitle1" sx={{ fontWeight: 700, color: '#e6eef2' }}>
          MixCompare
        </Typography>
        <Stack direction="row" spacing={0.75} alignItems="center">
          <Button
            size="small"
            variant="text"
            onClick={() => invokeCommand({ command: 'ui.identify', args: {} })}
            sx={{ color: '#90a4ae', minWidth: 0, touchAction: 'manipulation' }}
          >
            Identify
          </Button>
          <Chip
            size="small"
            label={phase === 'demo' ? 'DEMO' : phase === 'connected' ? 'LIVE' : 'SYNC'}
            sx={{
              bgcolor: phase === 'demo' ? '#ffab00' : '#2e7d32',
              color: phase === 'demo' ? '#14191c' : '#fff',
              fontWeight: 700,
              height: 22,
            }}
          />
        </Stack>
      </Box>

      {missing && (
        <Alert severity="error">
          プラグインが閉じられました。一覧画面に戻ってください。
        </Alert>
      )}

      {/* Big HOST / WAV Source Switcher */}
      <Stack direction="row" spacing={1.25}>
        <Button
          fullWidth
          disabled={missing}
          onClick={() => toggleBoolParam('SOURCE_SELECT', false)}
          sx={{
            height: 60,
            fontSize: 18,
            fontWeight: 800,
            borderRadius: 2,
            bgcolor: !isWav ? '#4fc3f7' : '#252c31',
            color: !isWav ? '#0c1317' : '#90a4ae',
            border: !isWav ? '2px solid #81d4fa' : '1px solid #333e45',
            touchAction: 'manipulation',
          }}
        >
          HOST (DAW)
        </Button>
        <Button
          fullWidth
          disabled={missing}
          onClick={() => toggleBoolParam('SOURCE_SELECT', true)}
          sx={{
            height: 60,
            fontSize: 18,
            fontWeight: 800,
            borderRadius: 2,
            bgcolor: isWav ? '#ffab00' : '#252c31',
            color: isWav ? '#14191c' : '#90a4ae',
            border: isWav ? '2px solid #ffd54f' : '1px solid #333e45',
            touchAction: 'manipulation',
          }}
        >
          WAV (REF)
        </Button>
      </Stack>

      {/* Level Meter */}
      <LevelMeterCanvas active={!missing} />

      {/* Transport & Seek */}
      <Paper sx={{ p: 1.5, bgcolor: '#252c31', borderRadius: 2, border: '1px solid #333e45' }}>
        <Stack spacing={1.25}>
          <Stack direction="row" spacing={1}>
            <Button
              fullWidth
              disabled={missing}
              variant="contained"
              onClick={() => toggleBoolParam('TRANSPORT_PLAYING', !isPlaying)}
              sx={{
                height: 44,
                fontWeight: 700,
                bgcolor: isPlaying ? '#ffab00' : '#4fc3f7',
                color: '#14191c',
                touchAction: 'manipulation',
              }}
            >
              {isPlaying ? 'PAUSE' : 'PLAY'}
            </Button>
            <Button
              disabled={missing}
              variant={isLoop ? 'contained' : 'outlined'}
              onClick={() => toggleBoolParam('TRANSPORT_LOOP_ENABLED', !isLoop)}
              sx={{ minWidth: 80, fontWeight: 700, touchAction: 'manipulation' }}
            >
              LOOP
            </Button>
            <Button
              disabled={missing}
              variant={lpfOn ? 'contained' : 'outlined'}
              onClick={() => toggleBoolParam('LPF_ENABLED', !lpfOn)}
              sx={{ minWidth: 72, fontWeight: 700, touchAction: 'manipulation' }}
            >
              LPF
            </Button>
          </Stack>

          {seekParam && (
            <TouchFader
              label="SEEK"
              value={seekParam.value}
              defaultNorm={seekParam.defaultNorm}
              displayText={seekParam.displayText}
              disabled={missing}
              accentColor="#ffab00"
              onBegin={() => beginParam('TRANSPORT_SEEK_NORM')}
              onChange={(v) => setParam('TRANSPORT_SEEK_NORM', v)}
              onEnd={() => endParam('TRANSPORT_SEEK_NORM')}
            />
          )}
        </Stack>
      </Paper>

      {/* Gains & LPF */}
      <Paper sx={{ p: 1.5, bgcolor: '#252c31', borderRadius: 2, border: '1px solid #333e45' }}>
        <Stack spacing={1.25}>
          {hostGain && (
            <TouchFader
              label="HOST GAIN"
              value={hostGain.value}
              defaultNorm={hostGain.defaultNorm}
              displayText={hostGain.displayText}
              disabled={missing}
              accentColor="#4fc3f7"
              onBegin={() => beginParam('HOST_GAIN')}
              onChange={(v) => setParam('HOST_GAIN', v)}
              onEnd={() => endParam('HOST_GAIN')}
            />
          )}
          {wavGain && (
            <TouchFader
              label="WAV GAIN"
              value={wavGain.value}
              defaultNorm={wavGain.defaultNorm}
              displayText={wavGain.displayText}
              disabled={missing}
              accentColor="#ffab00"
              onBegin={() => beginParam('PLAYLIST_GAIN')}
              onChange={(v) => setParam('PLAYLIST_GAIN', v)}
              onEnd={() => endParam('PLAYLIST_GAIN')}
            />
          )}
          {lpfOn && lpfFreq && (
            <TouchFader
              label="LPF CUTOFF"
              value={lpfFreq.value}
              defaultNorm={lpfFreq.defaultNorm}
              displayText={lpfFreq.displayText}
              disabled={missing}
              accentColor="#80cbc4"
              onBegin={() => beginParam('LPF_FREQ')}
              onChange={(v) => setParam('LPF_FREQ', v)}
              onEnd={() => endParam('LPF_FREQ')}
            />
          )}
        </Stack>
      </Paper>

      {/* Scrollable Playlist Region */}
      <Paper
        sx={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          bgcolor: '#252c31',
          borderRadius: 2,
          border: '1px solid #333e45',
          overflow: 'hidden',
        }}
      >
        <Box sx={{ px: 1.5, py: 0.75, borderBottom: '1px solid #333e45' }}>
          <Typography variant="caption" sx={{ color: '#90a4ae', fontWeight: 700 }}>
            PLAYLIST ({playlist.length})
          </Typography>
        </Box>
        <Box sx={{ flex: 1, overflowY: 'auto', p: 1 }}>
          <Stack spacing={0.75}>
            {playlist.map((item) => {
              const selected = item.id === activeTrackId;
              return (
                <Button
                  key={item.id}
                  disabled={missing}
                  onClick={() =>
                    invokeCommand({ command: 'mixcompare.selectTrack', args: { trackId: item.id } })
                  }
                  sx={{
                    justifyContent: 'space-between',
                    textTransform: 'none',
                    px: 1.5,
                    py: 1,
                    borderRadius: 1.5,
                    bgcolor: selected ? 'rgba(255, 171, 0, 0.2)' : '#1a2024',
                    color: selected ? '#ffd54f' : '#cfd8dc',
                    border: selected ? '1px solid #ffab00' : '1px solid #2c353b',
                    touchAction: 'manipulation',
                  }}
                >
                  <Typography variant="body2" noWrap sx={{ fontWeight: selected ? 700 : 500 }}>
                    {item.title}
                  </Typography>
                  <Typography variant="caption" className="mono" sx={{ ml: 1, color: '#90a4ae' }}>
                    {Math.floor(item.durationSec / 60)}:
                    {Math.floor(item.durationSec % 60)
                      .toString()
                      .padStart(2, '0')}
                  </Typography>
                </Button>
              );
            })}
          </Stack>
        </Box>
      </Paper>
    </Box>
  );
}
