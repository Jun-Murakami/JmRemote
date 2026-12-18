import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { alpha } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { useMemo } from 'react';
import {
  ControlScreen,
  insetSurface,
  isOn,
  LevelMeterCanvas,
  type MeterBar,
  ParamFader,
  useActiveInstance,
  useInstanceState,
  useInvokeCommand,
  useParam,
} from '../../core';
import { monoFontFamily, Panel, zeroColors } from '../../design';
import { readMixCompareState } from './state';

/** meterLayout.levelFields: hostPeakL, hostPeakR, playlistPeakL, playlistPeakR, lufsM. */
const METER_BARS: readonly MeterBar[] = [
  { label: 'HOST L', index: 0, color: zeroColors.primary },
  { label: 'HOST R', index: 1, color: zeroColors.primary },
  { label: 'WAV L', index: 2, color: zeroColors.accent },
  { label: 'WAV R', index: 3, color: zeroColors.accent },
];

/** Panel padding of this view (tighter than the Panel default, to fit one phone screen). */
const panelPadding = { px: 1.5, pt: 1.5, pb: 1.5 } as const;

/** LPF cutoff fader color (teal, distinct from the HOST / WAV colors). */
const LPF_COLOR = '#80cbc4';

/** Large HOST / WAV source button. */
function SourceButton({
  label,
  selected,
  color,
  disabled,
  onClick,
}: {
  label: string;
  selected: boolean;
  color: 'primary' | 'secondary';
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      fullWidth
      disabled={disabled}
      onClick={onClick}
      sx={{
        height: 60,
        fontSize: 18,
        fontWeight: 800,
        borderRadius: 2,
        bgcolor: selected ? `${color}.main` : 'background.paper',
        color: selected ? `${color}.contrastText` : 'text.secondary',
        border: selected ? 2 : 1,
        borderColor: selected ? `${color}.light` : 'divider',
        touchAction: 'manipulation',
        '&:hover': { bgcolor: selected ? `${color}.main` : 'background.paper' },
      }}
    >
      {label}
    </Button>
  );
}

export function MixCompareView() {
  const { missing } = useActiveInstance();
  const invokeCommand = useInvokeCommand();
  const state = useInstanceState();
  const source = useParam('SOURCE_SELECT');
  const playing = useParam('TRANSPORT_PLAYING');
  const loop = useParam('TRANSPORT_LOOP_ENABLED');
  const lpf = useParam('LPF_ENABLED');

  const isWav = isOn(source.param?.value ?? 0);
  const isPlaying = isOn(playing.param?.value ?? 0);
  const isLoop = isOn(loop.param?.value ?? 0);
  const lpfOn = isOn(lpf.param?.value ?? 0);

  const { playlist, activeTrackId } = useMemo(() => readMixCompareState(state), [state]);

  return (
    <ControlScreen title="MixCompare">
      {/* Big HOST / WAV Source Switcher */}
      <Stack direction="row" spacing={1.25}>
        <SourceButton
          label="HOST (DAW)"
          selected={!isWav}
          color="primary"
          disabled={missing}
          onClick={() => source.commit(0)}
        />
        <SourceButton
          label="WAV (REF)"
          selected={isWav}
          color="secondary"
          disabled={missing}
          onClick={() => source.commit(1)}
        />
      </Stack>

      {/* Level Meter */}
      <LevelMeterCanvas active={!missing} bars={METER_BARS} />

      {/* Transport & Seek */}
      <Panel sx={panelPadding}>
        <Stack spacing={1.25}>
          <Stack direction="row" spacing={1}>
            <Button
              fullWidth
              disabled={missing}
              variant="contained"
              color={isPlaying ? 'secondary' : 'primary'}
              onClick={() => playing.commit(isPlaying ? 0 : 1)}
              sx={{ height: 44, fontWeight: 700, touchAction: 'manipulation' }}
            >
              {isPlaying ? 'PAUSE' : 'PLAY'}
            </Button>
            <Button
              disabled={missing}
              variant={isLoop ? 'contained' : 'outlined'}
              onClick={() => loop.commit(isLoop ? 0 : 1)}
              sx={{ minWidth: 80, fontWeight: 700, touchAction: 'manipulation' }}
            >
              LOOP
            </Button>
            <Button
              disabled={missing}
              variant={lpfOn ? 'contained' : 'outlined'}
              onClick={() => lpf.commit(lpfOn ? 0 : 1)}
              sx={{ minWidth: 72, fontWeight: 700, touchAction: 'manipulation' }}
            >
              LPF
            </Button>
          </Stack>

          <ParamFader paramId="TRANSPORT_SEEK_NORM" label="SEEK" accentColor={zeroColors.accent} />
        </Stack>
      </Panel>

      {/* Gains & LPF */}
      <Panel sx={panelPadding}>
        <Stack spacing={1.25}>
          <ParamFader paramId="HOST_GAIN" label="HOST GAIN" accentColor={zeroColors.primary} />
          <ParamFader paramId="PLAYLIST_GAIN" label="WAV GAIN" accentColor={zeroColors.accent} />
          {lpfOn && <ParamFader paramId="LPF_FREQ" label="LPF CUTOFF" accentColor={LPF_COLOR} />}
        </Stack>
      </Panel>

      {/* Scrollable Playlist Region */}
      <Panel
        label={`PLAYLIST (${playlist.length})`}
        sx={{
          ...panelPadding,
          pt: 0.5,
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain' }}>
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
                    bgcolor: selected ? alpha(zeroColors.accent, 0.2) : insetSurface,
                    color: selected ? 'secondary.light' : 'text.primary',
                    border: 1,
                    borderColor: selected ? 'secondary.main' : 'divider',
                    touchAction: 'manipulation',
                  }}
                >
                  <Typography variant="body2" noWrap sx={{ fontWeight: selected ? 700 : 500 }}>
                    {item.title}
                  </Typography>
                  <Typography
                    variant="caption"
                    sx={{ ml: 1, fontFamily: monoFontFamily, color: 'text.secondary' }}
                  >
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
      </Panel>
    </ControlScreen>
  );
}
