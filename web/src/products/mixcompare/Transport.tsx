import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import { useRef, useState } from 'react';
import {
  isOn,
  useActiveInstance,
  useInstanceStateValue,
  useInvokeCommand,
  useParam,
  ZeroHorizontalSlider,
} from '../../core';
import { monoFontFamily, zeroColors } from '../../design';
import type { MixCompareTrack } from '../../protocol/types';
import { formatClock } from './curves';
import {
  PauseIcon,
  PlayArrowIcon,
  RepeatIcon,
  SkipNextIcon,
  SkipPreviousIcon,
  SyncIcon,
} from './icons';

interface TransportProps {
  playlist: readonly MixCompareTrack[];
  activeTrackId: string;
  durationSec: number;
}

/** After a seek, keep showing the target until the plugin reports a position near it. */
const SEEK_PENDING_MS = 800;

/**
 * The plugin's one-row transport is about 340 px wide; on phones up to 380 px wide two gaps are
 * trimmed by a few pixels so the row stays inside the panel.
 */
const NARROW = '@media (max-width: 380px)';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/**
 * MixCompare's transport (Transport.tsx) for the phone: the track and time row, the seek bar with
 * the loop range, then one row of buttons as in the plugin (play controls, the loop group, host
 * sync). While "Sync to Host" is on, the plugin follows the DAW and
 * the play, loop and seek controls are disabled, as in the plugin.
 */
export function Transport({ playlist, activeTrackId, durationSec }: TransportProps) {
  const { missing } = useActiveInstance();
  const invokeCommand = useInvokeCommand();
  const playing = useParam('TRANSPORT_PLAYING');
  const loop = useParam('TRANSPORT_LOOP_ENABLED');
  const seek = useParam('TRANSPORT_SEEK_NORM');
  const loopStart = useParam('LOOP_START_NORM');
  const loopEnd = useParam('LOOP_END_NORM');
  const hostSync = useParam('HOST_SYNC_ENABLED');
  const reportedPosition = useInstanceStateValue('positionSec');
  const hostSyncCapable = useInstanceStateValue('hostSyncCapable') !== false;

  const [dragPos, setDragPos] = useState<number | null>(null);
  const dragPosRef = useRef<number | null>(null);
  const pendingRef = useRef<{ pos: number; until: number } | null>(null);

  const index = playlist.findIndex((t) => t.id === activeTrackId);
  const current = index >= 0 ? playlist[index] : undefined;
  const duration = current ? durationSec || current.durationSec : 0;
  const isPlaying = isOn(playing.param?.value ?? 0);
  const isLoop = isOn(loop.param?.value ?? 0);
  const isSync = isOn(hostSync.param?.value ?? 0);
  const startNorm = clamp01(loopStart.param?.value ?? 0);
  const endNorm = clamp01(loopEnd.param?.value ?? 1);

  // Position: the plugin's positionSec; older builds only have the seek parameter.
  const actualPos =
    duration > 0
      ? typeof reportedPosition === 'number'
        ? clamp01(reportedPosition / duration)
        : clamp01(seek.param?.value ?? 0)
      : 0;
  const pending = pendingRef.current;
  let shownPos = actualPos;
  if (dragPos !== null) shownPos = dragPos;
  else if (pending) {
    if (Math.abs(actualPos - pending.pos) * duration < 0.5 || performance.now() > pending.until) {
      pendingRef.current = null;
    } else {
      shownPos = pending.pos;
    }
  }

  const locked = missing || isSync;
  const noTrack = !current || duration <= 0;
  const selectAt = (i: number) => {
    const target = playlist[Math.max(0, Math.min(playlist.length - 1, i))];
    if (target && target.id !== activeTrackId) {
      invokeCommand({ command: 'mixcompare.selectTrack', args: { trackId: target.id } });
    }
  };
  // Seeks go out as a command, not as the TRANSPORT_SEEK_NORM parameter: the plugin only reacts to
  // that parameter when its value changes, so pressing "jump to In" twice (same value) did nothing
  // the second time. The command seeks every time.
  const seekTo = (norm: number) => {
    if (duration <= 0) return;
    const target = clamp01(norm);
    pendingRef.current = { pos: target, until: performance.now() + SEEK_PENDING_MS };
    invokeCommand({ command: 'mixcompare.seek', args: { positionSec: target * duration } });
  };
  const markIn = () => {
    loopStart.commit(actualPos);
    loopEnd.commit(endNorm > actualPos ? endNorm : 1);
  };

  return (
    <Box>
      {/* Track and time */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          mt: 1,
          minHeight: 24,
          gap: 1,
        }}
      >
        <Typography variant="body2" color="text.secondary" noWrap sx={{ minWidth: 0 }}>
          {current?.title || 'No track selected'}
        </Typography>
        <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 0.75, flexShrink: 0 }}>
          <Typography variant="caption" noWrap sx={{ fontFamily: monoFontFamily }}>
            {formatClock(shownPos * duration)}
            <span style={{ margin: '0 0.2em' }}>/</span>
            {formatClock(duration)}
          </Typography>
          {isLoop && (
            <Typography
              variant="caption"
              color="text.secondary"
              noWrap
              sx={{ fontFamily: monoFontFamily }}
            >
              <RepeatIcon sx={{ fontSize: 13, mb: '-2px' }} />
              {formatClock(startNorm * duration)}-{formatClock(endNorm * duration)}
            </Typography>
          )}
        </Box>
      </Box>

      {/* Seek bar with the loop range */}
      <ZeroHorizontalSlider
        position={shownPos}
        disabled={noTrack || locked}
        color={isSync ? zeroColors.accent : zeroColors.primary}
        ariaLabel="Seek"
        ariaValueText={formatClock(shownPos * duration)}
        onBegin={() => {
          dragPosRef.current = shownPos;
        }}
        onChange={(p) => {
          dragPosRef.current = p;
          setDragPos(p);
        }}
        onEnd={() => {
          const target = dragPosRef.current;
          dragPosRef.current = null;
          setDragPos(null);
          if (target === null) return;
          seekTo(target);
        }}
        overlay={
          isLoop && !noTrack ? (
            <Box
              sx={{
                position: 'absolute',
                left: `${startNorm * 100}%`,
                right: `${(1 - endNorm) * 100}%`,
                top: -10,
                height: 20,
                bgcolor: 'rgba(79,195,247,0.25)',
                borderLeft: '1.5px solid rgba(255,255,255,0.5)',
                borderRight: '1.5px solid rgba(255,255,255,0.5)',
                borderRadius: '2px',
                pointerEvents: 'none',
              }}
            />
          ) : undefined
        }
      />

      {/* Buttons in one row, sized and spaced as in the plugin (Transport.tsx) */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 0.1,
          rowGap: 0.75,
          mt: 0.25,
          mb: 0.75,
          // Below ~370 px (small Android phones) Sync to Host wraps to a second line instead of
          // spilling out of the panel.
          flexWrap: 'wrap',
          '& .MuiButton-root': { whiteSpace: 'nowrap' },
        }}
      >
        <IconButton
          aria-label="Previous track"
          size="small"
          disabled={missing || index <= 0}
          onClick={() => selectAt(index - 1)}
          sx={{ width: 28, height: 28 }}
        >
          <SkipPreviousIcon />
        </IconButton>
        <IconButton
          aria-label={isPlaying ? 'Pause' : 'Play'}
          size="small"
          disabled={locked || noTrack}
          color={isPlaying ? 'primary' : 'default'}
          onClick={() => playing.commit(isPlaying ? 0 : 1)}
          sx={{ width: 28, height: 28 }}
        >
          {isPlaying ? <PauseIcon /> : <PlayArrowIcon />}
        </IconButton>
        <IconButton
          aria-label="Next track"
          size="small"
          disabled={missing || index < 0 || index >= playlist.length - 1}
          onClick={() => selectAt(index + 1)}
          sx={{ width: 28, height: 28 }}
        >
          <SkipNextIcon />
        </IconButton>

        {/* Loop group */}
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 0.1,
            pr: 0.5,
            ml: 0.25,
            mr: 0.75,
            border: 1,
            borderColor: isLoop ? 'primary.main' : 'divider',
            borderRadius: 1,
            [NARROW]: { ml: 0, mr: 0.5, pr: 0.25 },
          }}
        >
          <Button
            size="small"
            disabled={locked}
            onClick={() => loop.commit(isLoop ? 0 : 1)}
            startIcon={<RepeatIcon fontSize="small" sx={{ mr: -0.75 }} />}
            sx={{ color: isLoop ? 'primary.main' : 'text.primary', mr: -0.5 }}
          >
            Loop
          </Button>
          <IconButton
            aria-label="Jump to In"
            size="small"
            disabled={!isLoop || locked || noTrack}
            color={isLoop ? 'primary' : 'default'}
            onClick={() => seekTo(startNorm)}
            sx={{ p: 0.5 }}
          >
            <SkipPreviousIcon fontSize="small" />
          </IconButton>
          <Button
            size="small"
            disabled={!isLoop || locked || noTrack}
            color={isLoop ? 'primary' : 'inherit'}
            onClick={markIn}
            sx={{ minWidth: 'auto', px: 0.5, height: 24, lineHeight: 1.2, fontWeight: 600 }}
          >
            In
          </Button>
          <Button
            size="small"
            disabled={!isLoop || locked || noTrack}
            color={isLoop ? 'primary' : 'inherit'}
            onClick={() => loopEnd.commit(actualPos)}
            sx={{ minWidth: 'auto', px: 0.5, height: 24, lineHeight: 1.2, fontWeight: 600 }}
          >
            Out
          </Button>
        </Box>

        {/* Host sync */}
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            border: 1,
            borderColor: isSync ? 'secondary.main' : 'divider',
            borderRadius: 1,
          }}
        >
          <Button
            size="small"
            disabled={missing || !hostSyncCapable || hostSync.param === undefined}
            onClick={() => hostSync.commit(isSync ? 0 : 1)}
            startIcon={<SyncIcon fontSize="small" sx={{ mr: -1 }} />}
            sx={{
              py: 0.5,
              px: 1,
              color: isSync ? 'secondary.main' : 'text.primary',
              [NARROW]: { px: 0.5 },
            }}
          >
            Sync to Host
          </Button>
        </Box>
      </Box>
    </Box>
  );
}
