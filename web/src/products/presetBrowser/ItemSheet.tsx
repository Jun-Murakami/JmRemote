import Box from '@mui/material/Box';
import Drawer from '@mui/material/Drawer';
import type { BrowserController } from './controller';
import { Icon } from './icons';
import { type BrowserItem, canEditTags, placeOf } from './model';
import {
  type BrowserTheme,
  browserThemeSx,
  Caption,
  Chip,
  LINE,
  Pill,
  STAR,
  SURFACE,
  TEXT,
  TEXT_FAINT,
  TEXT_MUTED,
} from './parts';

// A row's sheet (long press): what the plugin's right-click menu and tag edit offer — ★ and the
// preset's tags — plus where it lives. Tags are written to the file by the plugin.

export function ItemSheet({
  b,
  theme,
  item,
  onClose,
}: {
  b: BrowserController;
  theme: BrowserTheme;
  item: BrowserItem | null;
  onClose: () => void;
}) {
  // Follow the row as the plugin rewrites it (its tags change after an edit).
  const live = item ? (b.byPath.get(item.path) ?? item) : null;
  const fav = live ? b.ctx.favorites.has(live.path) : false;
  const editable = live ? canEditTags(live.entry) : false;
  return (
    <Drawer
      anchor="bottom"
      open={live !== null}
      onClose={onClose}
      slotProps={{
        paper: {
          sx: {
            ...browserThemeSx(theme),
            bgcolor: SURFACE,
            color: TEXT,
            borderTopLeftRadius: 12,
            borderTopRightRadius: 12,
            maxWidth: 640,
            mx: 'auto',
            pb: 'max(16px, env(safe-area-inset-bottom))',
          },
        },
      }}
    >
      {live && (
        <Box sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: 1.75 }}>
          <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Box sx={{ fontSize: 17, fontWeight: 600, overflowWrap: 'anywhere' }}>
                {live.prefix && (
                  <Box component="span" sx={{ color: '#7d888e' }}>
                    {live.prefix}
                  </Box>
                )}
                {live.rest}
              </Box>
              <Box sx={{ fontSize: 12.5, color: TEXT_MUTED, mt: 0.5 }}>
                {[placeOf(live), live.keyModeLabel, live.assignLabel].filter(Boolean).join(' · ')}
              </Box>
            </Box>
            <Box
              component="button"
              type="button"
              aria-label="Close"
              onClick={onClose}
              sx={{
                border: 0,
                bgcolor: 'transparent',
                color: TEXT_MUTED,
                p: 0.5,
                cursor: 'pointer',
                display: 'flex',
              }}
            >
              <Icon name="close" size={22} />
            </Box>
          </Box>

          <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
            <Pill type="button" disabled={b.disabled} onClick={() => b.toggleFavorite(live.path)}>
              <Box component="span" sx={{ color: fav ? STAR : TEXT_MUTED, display: 'flex' }}>
                <Icon name={fav ? 'star' : 'starBorder'} />
              </Box>
              {fav ? 'Remove from Favorites' : 'Add to Favorites'}
            </Pill>
          </Box>

          {!live.isBuiltin && (
            <Box
              sx={{
                borderTop: `1px solid ${LINE}`,
                pt: 1.5,
                display: 'flex',
                flexDirection: 'column',
                gap: 1,
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <Caption>TAGS</Caption>
                {editable && live.tags.length > 0 && (
                  <Box
                    component="button"
                    type="button"
                    disabled={b.disabled}
                    onClick={() => b.setTags(live.path, [])}
                    sx={{
                      ml: 'auto',
                      border: 0,
                      bgcolor: 'transparent',
                      color: TEXT_MUTED,
                      fontSize: 12.5,
                      cursor: 'pointer',
                      fontFamily: 'inherit',
                    }}
                  >
                    Clear
                  </Box>
                )}
              </Box>
              {editable ? (
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
                  {b.rules.tags.map((tag) => (
                    <Chip
                      key={tag}
                      type="button"
                      data-variant="tag"
                      aria-pressed={live.tags.includes(tag)}
                      disabled={b.disabled}
                      onClick={() => b.toggleTag(live, tag)}
                    >
                      {tag}
                    </Chip>
                  ))}
                </Box>
              ) : (
                <Box sx={{ fontSize: 13, color: TEXT_FAINT }}>
                  {live.tags.length > 0 ? live.tags.join(' · ') : 'No tags'} — this {b.noun.one}'s
                  tags can't be changed.
                </Box>
              )}
              {editable && live.tagOrigin === 'meta' && (
                <Box
                  component="button"
                  type="button"
                  disabled={b.disabled}
                  onClick={() => b.setTags(live.path, null)}
                  sx={{
                    alignSelf: 'flex-start',
                    border: 0,
                    bgcolor: 'transparent',
                    color: TEXT_MUTED,
                    fontSize: 12.5,
                    p: 0,
                    cursor: 'pointer',
                    fontFamily: 'inherit',
                    textDecoration: 'underline',
                  }}
                >
                  Use the tag from the folder / name
                </Box>
              )}
              {editable && live.tagOrigin !== 'meta' && live.tags.length > 0 && (
                <Box sx={{ fontSize: 12, color: TEXT_FAINT }}>
                  From the {live.tagOrigin === 'folder' ? 'folder' : 'name'}
                </Box>
              )}
            </Box>
          )}
        </Box>
      )}
    </Drawer>
  );
}
