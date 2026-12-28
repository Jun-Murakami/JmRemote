import Box from '@mui/material/Box';
import Drawer from '@mui/material/Drawer';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import type { BrowserController } from './controller';
import { LoadToSegment, ModeChips, SearchField, SourceList, TagChips } from './FilterSections';
import { ItemSheet } from './ItemSheet';
import { Icon } from './icons';
import { activeFilterCount, type BrowserItem, scopeLabel } from './model';
import { PhonePresetList, StatusLine, TabletPresetList } from './PresetList';
import {
  ACCENT_LINE,
  type BrowserTheme,
  browserThemeSx,
  Caption,
  LINE,
  Pill,
  SURFACE,
  SURFACE_SIDE,
  TEXT,
  TEXT_MUTED,
} from './parts';
import { cancelRecentTimer, usePresetBrowserStore } from './store';

// The preset browser as a screen of its own (Synth-80, Synth81Z). On a tablet it gets the plugin's
// layout (search on top, TAG / MODE chips with Synth-80's LOAD TO, the source column on the left,
// the column list); a phone keeps the list and the search on screen and moves the filters into a
// drawer. The product gives the list (useBrowserController), its colours and the caption of the
// loaded preset, and may add a control to the top row (Synth81Z's SINGLE / PERFORMANCE).

/** At least this wide and tall for the plugin's layout (a tablet; not a phone in landscape). */
const TABLET_MIN_W = 700;
const TABLET_MIN_H = 560;

function useSize(): [(el: HTMLElement | null) => void, { w: number; h: number }] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  // One justified effect: observes the element's size (external system).
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      const w = Math.round(r.width);
      const h = Math.round(r.height);
      setSize((cur) => (cur.w === w && cur.h === h ? cur : { w, h }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, size];
}

/**
 * The phone's restore point lives while this screen is open (the plugin's browser keeps its own).
 * `epoch` renews it: Synth81Z's mode, whose restore point is the sound of that mode.
 */
function useRestorePoint(b: BrowserController, epoch: string) {
  const ref = useRef(b);
  ref.current = b;
  const { instanceId, uiKey } = b;
  // One justified effect: the restore point and the Recent timer belong to the screen's lifetime
  // on the plugin (an external system): made when it opens, dropped when it closes. Only the
  // instance, the list and the epoch are dependencies, so a reconnect or a re-render never moves
  // the restore point.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new epoch (Synth81Z's mode) renews the restore point.
  useEffect(() => {
    if (!instanceId || ref.current.features.restore === false) return;
    // Restore turns on once another sound is tried after this point.
    usePresetBrowserStore.getState().update(uiKey, { selected: null });
    const { invoke, commands } = ref.current;
    invoke(commands.captureRestore());
    return () => {
      cancelRecentTimer();
      const latest = ref.current;
      latest.invoke(latest.commands.discardRestore());
    };
  }, [instanceId, uiKey, epoch]);
}

function RestoreButton({ b }: { b: BrowserController }) {
  const point = b.state.restore;
  // As the plugin: active once another sound was tried after opening.
  const enabled = point !== null && b.ui.selected !== null && !b.disabled;
  return (
    <Pill
      type="button"
      disabled={!enabled}
      onClick={b.restore}
      title="Back to the sound you had when you opened the browser"
      sx={{ maxWidth: '100%', overflow: 'hidden' }}
    >
      <Icon name="restore" />
      Restore
      {point && <span className="soft">{point.name}</span>}
    </Pill>
  );
}

/** Back to the editor (the browser is a screen of its own, opened from the preset name). */
function BackButton({ onBack }: { onBack: () => void }) {
  return (
    <Pill
      type="button"
      onClick={onBack}
      aria-label="Back to the editor"
      title="Back to the editor"
      sx={{ px: '6px', flexShrink: 0 }}
    >
      <Icon name="chevronLeft" />
    </Pill>
  );
}

interface HeaderProps {
  caption: string;
  onBack?: () => void;
  /** A control at the end of the loaded preset's row. */
  extra?: ReactNode;
}

function CurrentPreset({ b, caption, onBack, extra }: HeaderProps & { b: BrowserController }) {
  return (
    <Box sx={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 1 }}>
      {onBack && <BackButton onBack={onBack} />}
      <Caption>{caption}</Caption>
      <Box
        sx={{
          minWidth: 0,
          flex: extra ? 1 : '0 1 auto',
          fontFamily: '"Red Hat Mono", monospace',
          fontSize: 16,
          color: TEXT,
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
        }}
      >
        {b.state.current.name || '—'}
      </Box>
      {extra}
    </Box>
  );
}

function PhoneBrowser({
  b,
  theme,
  header,
  openSheet,
  wide,
}: {
  b: BrowserController;
  theme: BrowserTheme;
  header: HeaderProps;
  openSheet: (item: BrowserItem) => void;
  /** A phone in landscape: the preset, search, filters and Restore share one row (more list). */
  wide: boolean;
}) {
  const [drawer, setDrawer] = useState(false);
  const badge = activeFilterCount(b.ui.filter);
  const scope = scopeLabel({ ...b.ui.filter, query: '' }, b.items, b.rules);
  return (
    <>
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          gap: 1,
          p: 1,
          borderBottom: `1px solid ${LINE}`,
        }}
      >
        {/* Portrait: the preset on its own row, then search, filters and Restore. Landscape: one
            row. Restore always sits right of the filter button; the search box takes about half
            of the width it would have alone with the filter button. */}
        <Box
          sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: wide ? 'nowrap' : 'wrap' }}
        >
          <Box sx={{ flex: wide ? '1 1 140px' : '1 0 100%', minWidth: 0, display: 'flex' }}>
            <CurrentPreset b={b} {...header} />
          </Box>
          {/* One row that never wraps: a wrapping row breaks before Restore shrinks. */}
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 1,
              minWidth: 0,
              flex: wide ? '0 1 auto' : '1 0 100%',
            }}
          >
            <Box
              sx={{
                display: 'flex',
                minWidth: 96,
                flex: wide ? '0 1 180px' : '0 1 calc((100% - 52px) / 2)',
              }}
            >
              <SearchField b={b} />
            </Box>
            <Pill
              type="button"
              aria-pressed={badge > 0}
              aria-label="Filters"
              onClick={() => setDrawer(true)}
            >
              <Icon name="tune" />
              {badge > 0 && <span className="badge">{badge}</span>}
            </Pill>
            <Box
              sx={{ display: 'flex', minWidth: 0, flex: '0 1 auto', maxWidth: wide ? 220 : 'none' }}
            >
              {b.features.restore !== false && <RestoreButton b={b} />}
            </Box>
          </Box>
        </Box>
        {(scope || b.ui.loadTarget !== 'patch') && (
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 1,
              minHeight: 24,
              fontSize: 12.5,
              color: TEXT_MUTED,
            }}
          >
            {b.ui.loadTarget !== 'patch' && (
              <Box
                component="span"
                sx={{ color: ACCENT_LINE, fontWeight: 600, letterSpacing: '0.06em', flexShrink: 0 }}
              >
                → {b.ui.loadTarget.toUpperCase()}
              </Box>
            )}
            <Box
              sx={{
                flex: 1,
                minWidth: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {scope}
            </Box>
            {scope && (
              <Box
                component="button"
                type="button"
                onClick={b.clearFilters}
                sx={{
                  border: 0,
                  bgcolor: 'transparent',
                  color: TEXT_MUTED,
                  fontFamily: 'inherit',
                  fontSize: 12.5,
                  cursor: 'pointer',
                  p: 0,
                  flexShrink: 0,
                }}
              >
                Clear
              </Box>
            )}
          </Box>
        )}
      </Box>
      <PhonePresetList b={b} onOpenSheet={openSheet} />
      <StatusLine b={b} />
      <Drawer
        anchor="right"
        open={drawer}
        onClose={() => setDrawer(false)}
        slotProps={{
          paper: {
            sx: {
              ...browserThemeSx(theme),
              width: 'min(360px, 88vw)',
              bgcolor: SURFACE,
              color: TEXT,
              pt: 'max(12px, env(safe-area-inset-top))',
              pb: 'max(12px, env(safe-area-inset-bottom))',
              pr: 'env(safe-area-inset-right)',
            },
          },
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', px: 2, pb: 1 }}>
          <Box sx={{ flex: 1, fontSize: 16, fontWeight: 600 }}>Filters</Box>
          <Box
            component="button"
            type="button"
            aria-label="Close filters"
            onClick={() => setDrawer(false)}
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
        <Box
          sx={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            px: 2,
            display: 'flex',
            flexDirection: 'column',
            gap: 2,
          }}
        >
          {b.features.loadTo && <LoadToSegment b={b} />}
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
            <Caption>TAG</Caption>
            <TagChips b={b} />
          </Box>
          {b.features.keyModes && (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
              <Caption>MODE</Caption>
              <ModeChips b={b} />
            </Box>
          )}
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
            <Caption>SOURCE</Caption>
            <SourceList b={b} />
          </Box>
        </Box>
        <Box sx={{ display: 'flex', gap: 1, px: 2, pt: 1.5, borderTop: `1px solid ${LINE}` }}>
          <Pill type="button" disabled={badge === 0} onClick={b.clearFilters}>
            Clear filters
          </Pill>
          <Box sx={{ flex: 1 }} />
          <Pill type="button" aria-pressed onClick={() => setDrawer(false)}>
            Show {b.list.length}
          </Pill>
        </Box>
      </Drawer>
    </>
  );
}

function TabletBrowser({
  b,
  header,
  openSheet,
}: {
  b: BrowserController;
  header: HeaderProps;
  openSheet: (item: BrowserItem) => void;
}) {
  return (
    <>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1.5,
          px: 1.5,
          py: 1.25,
          borderBottom: `1px solid ${LINE}`,
        }}
      >
        <Box sx={{ flex: '1 1 120px', display: 'flex', minWidth: 0 }}>
          <CurrentPreset b={b} {...header} />
        </Box>
        <Box sx={{ flex: '2 1 80px', maxWidth: 160, display: 'flex', minWidth: 0 }}>
          <SearchField b={b} />
        </Box>
        <Box sx={{ flex: '0 1 auto', maxWidth: 260, display: 'flex', minWidth: 0, ml: 'auto' }}>
          {b.features.restore !== false && <RestoreButton b={b} />}
        </Box>
      </Box>
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          gap: 0.75,
          px: 1.5,
          py: 1,
          borderBottom: `1px solid ${LINE}`,
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Box sx={{ width: 46, flexShrink: 0 }}>
            <Caption>TAG:</Caption>
          </Box>
          <TagChips b={b} />
        </Box>
        {b.features.keyModes && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Box sx={{ width: 46, flexShrink: 0 }}>
              <Caption>MODE:</Caption>
            </Box>
            <ModeChips b={b} />
            {b.features.loadTo && (
              <Box sx={{ ml: 'auto', pl: 1, flexShrink: 0 }}>
                <LoadToSegment b={b} compact />
              </Box>
            )}
          </Box>
        )}
      </Box>
      <Box sx={{ flex: 1, minHeight: 0, display: 'flex' }}>
        <Box
          sx={{
            width: 230,
            flexShrink: 0,
            bgcolor: SURFACE_SIDE,
            borderRight: `1px solid ${LINE}`,
            overflowY: 'auto',
            p: 1,
          }}
        >
          <SourceList b={b} />
        </Box>
        <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
          <TabletPresetList b={b} onOpenSheet={openSheet} />
        </Box>
      </Box>
      <StatusLine b={b} />
    </>
  );
}

/** The preset browser: a screen of its own, with the restore point of the moment it opened. */
export function BrowserScreen({
  b,
  theme,
  caption,
  onBack,
  headerExtra,
  restoreEpoch = '',
}: {
  b: BrowserController;
  theme: BrowserTheme;
  /** The loaded preset's caption ("PATCH", "VOICE", "PERFORMANCE"). */
  caption: string;
  onBack?: () => void;
  headerExtra?: ReactNode;
  /** A new value renews the phone's restore point (Synth81Z: the mode). */
  restoreEpoch?: string;
}) {
  const [measure, size] = useSize();
  const [sheet, setSheet] = useState<BrowserItem | null>(null);
  useRestorePoint(b, restoreEpoch);
  const tablet = size.w >= TABLET_MIN_W && size.h >= TABLET_MIN_H;
  const header: HeaderProps = { caption, onBack, extra: headerExtra };
  return (
    <>
      <Box
        ref={measure}
        sx={{
          ...browserThemeSx(theme),
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          bgcolor: SURFACE,
          color: TEXT,
          borderRadius: 1,
          overflow: 'hidden',
          border: `1px solid ${LINE}`,
        }}
      >
        {size.w > 0 &&
          (tablet ? (
            <TabletBrowser b={b} header={header} openSheet={setSheet} />
          ) : (
            <PhoneBrowser
              b={b}
              theme={theme}
              header={header}
              openSheet={setSheet}
              wide={size.w >= 600}
            />
          ))}
      </Box>
      <ItemSheet b={b} theme={theme} item={sheet} onClose={() => setSheet(null)} />
    </>
  );
}
