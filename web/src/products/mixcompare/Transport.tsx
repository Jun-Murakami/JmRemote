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

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/**
 * MixCompare's transport (Transport.tsx) for the phone: the track and time row, the seek bar with
 * the loop range, then the buttons in two rows (play controls, loop and host sync) so that each
 * button is big enough for a finger. While "Sync to Host" is on, the plugin follows the DAW and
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
          pendingRef.current = { pos: target, until: performance.now() + SEEK_PENDING_MS };
          seek.commit(target);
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

      {/* Row 1: previous / play-pause / next */}
      <Box
        sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 2, mt: 0.25 }}
      >
        <IconButton
          aria-label="Previous track"
          disabled={missing || index <= 0}
          onClick={() => selectAt(index - 1)}
          sx={{ width: 44, height: 44 }}
        >
          <SkipPreviousIcon />
        </IconButton>
        <IconButton
          aria-label={isPlaying ? 'Pause' : 'Play'}
          disabled={locked || noTrack}
          color={isPlaying ? 'primary' : 'default'}
          onClick={() => playing.commit(isPlaying ? 0 : 1)}
          sx={{
            width: 52,
            height: 52,
            border: 1,
            borderColor: isPlaying ? 'primary.main' : 'divider',
          }}
        >
          {isPlaying ? (
            <PauseIcon sx={{ fontSize: 30 }} />
          ) : (
            <PlayArrowIcon sx={{ fontSize: 30 }} />
          )}
        </IconButton>
        <IconButton
          aria-label="Next track"
          disabled={missing || index < 0 || index >= playlist.length - 1}
          onClick={() => selectAt(index + 1)}
          sx={{ width: 44, height: 44 }}
        >
          <SkipNextIcon />
        </IconButton>
      </Box>

      {/* Row 2: loop group and host sync */}
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'stretch',
          gap: 1,
          mt: 0.75,
          mb: 0.5,
        }}
      >
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            border: 1,
            borderColor: isLoop ? 'primary.main' : 'divider',
            borderRadius: 1,
            pr: 0.5,
          }}
        >
          <Button
            size="small"
            disabled={locked}
            onClick={() => loop.commit(isLoop ? 0 : 1)}
            startIcon={<RepeatIcon fontSize="small" sx={{ mr: -0.5 }} />}
            sx={{ color: isLoop ? 'primary.main' : 'text.primary', minHeight: 36 }}
          >
            Loop
          </Button>
          <IconButton
            aria-label="Jump to In"
            size="small"
            disabled={!isLoop || locked || noTrack}
            color={isLoop ? 'primary' : 'default'}
            onClick={() => seek.commit(startNorm)}
            sx={{ width: 36, height: 36 }}
          >
            <SkipPreviousIcon fontSize="small" />
          </IconButton>
          <Button
            size="small"
            disabled={!isLoop || locked || noTrack}
            color={isLoop ? 'primary' : 'inherit'}
            onClick={markIn}
            sx={{ minWidth: 40, minHeight: 36, px: 1, fontWeight: 600 }}
          >
            In
          </Button>
          <Button
            size="small"
            disabled={!isLoop || locked || noTrack}
            color={isLoop ? 'primary' : 'inherit'}
            onClick={() => loopEnd.commit(actualPos)}
            sx={{ minWidth: 40, minHeight: 36, px: 1, fontWeight: 600 }}
          >
            Out
          </Button>
        </Box>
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
            startIcon={<SyncIcon fontSize="small" sx={{ mr: -0.5 }} />}
            sx={{ px: 1.25, minHeight: 36, color: isSync ? 'secondary.main' : 'text.primary' }}
          >
            Sync to Host
          </Button>
        </Box>
      </Box>
    </Box>
  );
}
