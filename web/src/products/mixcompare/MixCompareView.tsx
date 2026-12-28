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
import { PLAYLIST_MIN_HEIGHT, PlaylistList } from './PlaylistList';
import { SourceSwitch } from './SourceSwitch';
import { readMixCompareState } from './state';
import { Transport } from './Transport';

/**
 * MixCompare on the phone: the plugin window (MixCompare webui App.tsx) almost as is, top to
 * bottom: playlist with the transport, the HOST / PLAYLIST switch (overlapping the panel a little),
 * gain faders and meters, the low pass filter. File management (add, save, clear, reorder) stays
 * on the computer.
 *
 * Everything down to the low pass filter is always on screen and the playlist takes the height that
 * is left. Only when even three playlist rows do not fit (PLAYLIST_MIN_ROWS) does the whole view
 * scroll, with the playlist kept at three rows and scrolling inside.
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
          // Phones draw overlay scroll indicators; a desktop-style scrollbar would take width and
          // push the one-row transport onto two lines.
          scrollbarWidth: 'none',
          '&::-webkit-scrollbar': { display: 'none' },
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
          {/* Grows with the screen; never below three rows (then the whole view scrolls). */}
          <Box sx={{ flex: '1 1 0', minHeight: PLAYLIST_MIN_HEIGHT, overflow: 'hidden' }}>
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
        {/* As in the plugin: the switch's top edge overlaps the playlist panel a little
            (16 px below the panel, pulled up 20 px; here the 12 px gap plus -16 px). */}
        <Box sx={{ flexShrink: 0, mt: '-16px', position: 'relative', zIndex: 1 }}>
          <SourceSwitch />
        </Box>
        {/* Closer to its neighbours than the view's gap: the faders' value boxes stand above the
            rails, and a small phone (375 x 667) must still show everything without scrolling. */}
        <Box sx={{ flexShrink: 0, mt: '-8px', mb: '-6px' }}>
          <MeterSection />
        </Box>
        <Box sx={{ flexShrink: 0 }}>
          <LpfControl />
        </Box>
      </Box>
    </ControlScreen>
  );
}
