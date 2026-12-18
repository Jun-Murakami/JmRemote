import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import { useCallback, useMemo } from 'react';
import {
  ControlScreen,
  useActiveInstance,
  useInstanceStateValue,
  useInvokeCommand,
} from '../../core';
import type { JsonObject } from '../../protocol/types';
import { LpfControl } from './LpfControl';
import { MeterSection } from './MeterSection';
import { PlaylistList } from './PlaylistList';
import { SourceSwitch } from './SourceSwitch';
import { readMixCompareState } from './state';
import { Transport } from './Transport';

/**
 * MixCompare on the phone: the plugin window (MixCompare webui App.tsx) almost as is, top to
 * bottom: playlist with the transport (two rows of buttons here), the HOST / PLAYLIST switch,
 * gain faders and meters, the low pass filter. File management (add, save, clear, reorder) stays
 * on the computer.
 *
 * The playlist takes the height that is left. On a phone too short for everything, the whole
 * screen scrolls and the playlist keeps a minimum height with its own scrolling.
 */
export function MixCompareView() {
  const { missing } = useActiveInstance();
  const invokeCommand = useInvokeCommand();
  // Field by field, so the playback position (positionSec, 10 Hz) does not re-render this view.
  const activeTrackId = useInstanceStateValue('activeTrackId');
  const durationSec = useInstanceStateValue('durationSec');
  const playlistValue = useInstanceStateValue('playlist');
  const state = useMemo(
    () =>
      readMixCompareState({ activeTrackId, durationSec, playlist: playlistValue } as JsonObject),
    [activeTrackId, durationSec, playlistValue],
  );
  const selectTrack = useCallback(
    (trackId: string) => invokeCommand({ command: 'mixcompare.selectTrack', args: { trackId } }),
    [invokeCommand],
  );

  return (
    <ControlScreen title="MixCompare">
      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          overscrollBehavior: 'contain',
          display: 'flex',
          flexDirection: 'column',
          gap: 1.5,
          // Room for the fader thumbs at the ends of their travel.
          pb: 0.5,
        }}
      >
        <Paper
          elevation={2}
          sx={{ p: 1, display: 'flex', flexDirection: 'column', flex: '1 0 auto' }}
        >
          <Typography variant="body2" sx={{ mb: 0.5 }}>
            Playlist
          </Typography>
          <Box sx={{ flex: '1 1 0', minHeight: 96, overflow: 'hidden' }}>
            <PlaylistList
              playlist={state.playlist}
              activeTrackId={state.activeTrackId}
              disabled={missing}
              onSelect={selectTrack}
            />
          </Box>
          <Transport
            playlist={state.playlist}
            activeTrackId={state.activeTrackId}
            durationSec={state.durationSec}
          />
        </Paper>
        <Box sx={{ flexShrink: 0 }}>
          <SourceSwitch />
        </Box>
        <Box sx={{ flexShrink: 0 }}>
          <MeterSection />
        </Box>
        <Box sx={{ flexShrink: 0 }}>
          <LpfControl />
        </Box>
      </Box>
    </ControlScreen>
  );
}
