import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { memo } from 'react';
import { monoFontFamily } from '../../design';
import type { MixCompareTrack } from '../../protocol/types';
import { formatDuration } from './curves';

/** Height of one row (px). */
export const PLAYLIST_ROW_HEIGHT = 32;
const LIST_PADDING = 4; // p: 0.5
const LIST_BORDER = 1;
/** Rows the playlist always shows; if the screen cannot fit them, the whole view scrolls instead. */
export const PLAYLIST_MIN_ROWS = 3;
/** Height of the well with exactly PLAYLIST_MIN_ROWS rows (rows + padding + border). */
export const PLAYLIST_MIN_HEIGHT =
  PLAYLIST_MIN_ROWS * PLAYLIST_ROW_HEIGHT + 2 * (LIST_PADDING + LIST_BORDER);

interface PlaylistListProps {
  playlist: readonly MixCompareTrack[];
  activeTrackId: string;
  disabled: boolean;
  onSelect: (trackId: string) => void;
}

/** Base name in the normal color, extension dimmed (PlaylistItem.tsx). */
function TrackName({ title }: { title: string }) {
  const dot = title.lastIndexOf('.');
  if (dot <= 0) return <>{title}</>;
  return (
    <>
      {title.substring(0, dot)}
      <span style={{ color: 'rgba(255, 255, 255, 0.5)', marginLeft: 2 }}>
        {title.substring(dot).toLowerCase()}
      </span>
    </>
  );
}

/**
 * The playlist well of MixCompare's plugin window: rows with the file name and length, the
 * current track on primary.dark. Files are added, removed and reordered on the computer; the
 * phone only selects (mixcompare.selectTrack).
 */
export const PlaylistList = memo(function PlaylistList({
  playlist,
  activeTrackId,
  disabled,
  onSelect,
}: PlaylistListProps) {
  return (
    <Box
      sx={{
        height: '100%',
        boxSizing: 'border-box',
        border: LIST_BORDER,
        borderColor: 'divider',
        borderRadius: 1,
        overflowY: 'auto',
        overscrollBehavior: 'contain',
        p: `${LIST_PADDING}px`,
      }}
    >
      {playlist.length === 0 ? (
        <Box
          sx={{
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            p: 1,
          }}
        >
          <Typography color="text.secondary" align="center" variant="body2">
            No files in playlist. Add files in MixCompare on your computer.
          </Typography>
        </Box>
      ) : (
        playlist.map((item) => {
          const active = item.id === activeTrackId;
          return (
            <Box
              key={item.id}
              component="button"
              type="button"
              disabled={disabled}
              onClick={() => onSelect(item.id)}
              sx={{
                all: 'unset',
                boxSizing: 'border-box',
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                height: PLAYLIST_ROW_HEIGHT,
                flexShrink: 0,
                px: 1,
                borderRadius: 1,
                cursor: disabled ? 'default' : 'pointer',
                bgcolor: active ? 'primary.dark' : 'transparent',
                touchAction: 'manipulation',
                '&:active': { bgcolor: active ? 'primary.dark' : 'action.hover' },
              }}
            >
              <Typography
                variant="caption"
                noWrap
                sx={{
                  flex: 1,
                  minWidth: 0,
                  letterSpacing: '0.05em',
                  color: active ? '#fff' : 'text.primary',
                }}
              >
                <TrackName title={item.title} />
              </Typography>
              <Typography
                variant="caption"
                sx={{
                  fontFamily: monoFontFamily,
                  color: active ? 'text.primary' : 'text.secondary',
                  flexShrink: 0,
                }}
              >
                {formatDuration(item.durationSec)}
              </Typography>
            </Box>
          );
        })
      )}
    </Box>
  );
});
