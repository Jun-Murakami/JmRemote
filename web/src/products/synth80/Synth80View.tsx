import Box from '@mui/material/Box';
import Drawer from '@mui/material/Drawer';
import { useEffect, useRef, useState } from 'react';
import { ControlScreen, useInstanceState, useInvokeCommand } from '../../core';
import { cancelRecentTimer, useSynth80BrowserStore } from './browserStore';
import { EditorHeader } from './editor/EditorHeader';
import { FullEditor } from './editor/FullEditor';
import { ModPage } from './editor/ModPage';
import type { EditorMode } from './editor/modes';
import { EffectPage, GlobalPage, VcaPage, VcfPage, VcoPage } from './editor/pages';
import { LoadToSegment, ModeChips, SearchField, SourceList, TagChips } from './FilterSections';
import { ItemSheet } from './ItemSheet';
import { Icon } from './icons';
import { PhonePresetList, StatusLine, TabletPresetList } from './PresetList';
import type { ToneSlot } from './params';
import { Caption, LINE, Pill, SURFACE, SURFACE_SIDE, TEXT, TEXT_MUTED } from './parts';
import { activeFilterCount, type BrowserItem, scopeLabel } from './presetModel';
import { readSynth80State } from './state';
import { type BrowserController, useBrowser } from './useBrowser';

// Synth-80 on the phone: the editor (its patch name always on top; a tap opens the preset browser)
// and the preset browser as a screen of its own. The browser on a tablet gets the plugin's layout
// (search and LOAD TO on top, TAG / MODE chips, the source column on the left, the column list);
// a phone keeps the list and the search on screen and moves the filters into a drawer.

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

/** The phone's restore point lives while this screen is open (the plugin's browser keeps its own). */
function useRestorePoint(instanceId: string) {
  const invokeCommand = useInvokeCommand();
  const invokeRef = useRef(invokeCommand);
  invokeRef.current = invokeCommand;
  // One justified effect: the restore point and the Recent timer belong to the screen's lifetime
  // on the plugin (an external system): made when it opens, dropped when it closes. Only the
  // instance id is a dependency, so a reconnect or a re-render never moves the restore point.
  useEffect(() => {
    if (!instanceId) return;
    // Restore turns on once another sound is tried after this point.
    useSynth80BrowserStore.getState().update(instanceId, { selected: null });
    invokeRef.current({ command: 'synth80.captureRestore', args: {} });
    return () => {
      cancelRecentTimer();
      invokeRef.current({ command: 'synth80.discardRestore', args: {} });
    };
  }, [instanceId]);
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

/** Back to the editor (the browser is a screen of its own, opened from the patch name). */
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

function CurrentPatch({ b, onBack }: { b: BrowserController; onBack: () => void }) {
  return (
    <Box sx={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 1 }}>
      <BackButton onBack={onBack} />
      <Caption>PATCH</Caption>
      <Box
        sx={{
          minWidth: 0,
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
    </Box>
  );
}

function PhoneBrowser({
  b,
  openSheet,
  wide,
  onBack,
}: {
  b: BrowserController;
  openSheet: (item: BrowserItem) => void;
  onBack: () => void;
  /** A phone in landscape: the patch, search, filters and Restore share one row (more list). */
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
        {/* Portrait: the patch on its own row, then search, filters and Restore. Landscape: one row.
            Restore always sits right of the filter button; the search box takes about half of the
            width it would have alone with the filter button. */}
        <Box
          sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: wide ? 'nowrap' : 'wrap' }}
        >
          <Box sx={{ flex: wide ? '1 1 140px' : '1 0 100%', minWidth: 0, display: 'flex' }}>
            <CurrentPatch b={b} onBack={onBack} />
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
              <RestoreButton b={b} />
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
                sx={{ color: '#4fc3f7', fontWeight: 600, letterSpacing: '0.06em', flexShrink: 0 }}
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
                onClick={() =>
                  b.setFilter({ source: { kind: 'all' }, tags: [], untagged: false, keyModes: [] })
                }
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
          <LoadToSegment b={b} />
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
            <Caption>TAG</Caption>
            <TagChips b={b} />
          </Box>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
            <Caption>MODE</Caption>
            <ModeChips b={b} />
          </Box>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
            <Caption>SOURCE</Caption>
            <SourceList b={b} />
          </Box>
        </Box>
        <Box sx={{ display: 'flex', gap: 1, px: 2, pt: 1.5, borderTop: `1px solid ${LINE}` }}>
          <Pill
            type="button"
            disabled={badge === 0}
            onClick={() =>
              b.setFilter({ source: { kind: 'all' }, tags: [], untagged: false, keyModes: [] })
            }
          >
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
  openSheet,
  onBack,
}: {
  b: BrowserController;
  openSheet: (item: BrowserItem) => void;
  onBack: () => void;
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
          <CurrentPatch b={b} onBack={onBack} />
        </Box>
        <Box sx={{ flex: '2 1 80px', maxWidth: 160, display: 'flex', minWidth: 0 }}>
          <SearchField b={b} />
        </Box>
        <LoadToSegment b={b} compact />
        <Box sx={{ flex: '0 1 auto', maxWidth: 260, display: 'flex', minWidth: 0, ml: 'auto' }}>
          <RestoreButton b={b} />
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
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Box sx={{ width: 46, flexShrink: 0 }}>
            <Caption>MODE:</Caption>
          </Box>
          <ModeChips b={b} />
        </Box>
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
function BrowserScreen({ onBack }: { onBack: () => void }) {
  const b = useBrowser();
  const [measure, size] = useSize();
  const [sheet, setSheet] = useState<BrowserItem | null>(null);
  useRestorePoint(b.instanceId);
  const tablet = size.w >= TABLET_MIN_W && size.h >= TABLET_MIN_H;
  return (
    <>
      <Box
        ref={measure}
        sx={{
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
            <TabletBrowser b={b} openSheet={setSheet} onBack={onBack} />
          ) : (
            <PhoneBrowser b={b} openSheet={setSheet} wide={size.w >= 600} onBack={onBack} />
          ))}
      </Box>
      <ItemSheet b={b} item={sheet} onClose={() => setSheet(null)} />
    </>
  );
}

function EditorPage({ mode, slot }: { mode: EditorMode; slot: ToneSlot }) {
  switch (mode) {
    case 'mod':
      return <ModPage slot={slot} />;
    case 'vco':
      return <VcoPage slot={slot} />;
    case 'vcf':
      return <VcfPage slot={slot} />;
    case 'vca':
      return <VcaPage slot={slot} />;
    case 'effect':
      return <EffectPage />;
    case 'global':
      return <GlobalPage slot={slot} />;
    default:
      return <FullEditor slot={slot} />;
  }
}

/**
 * The editor: the patch name (it opens the browser), the tone tabs and the mode tabs over the
 * panel in Full mode or one of the pages.
 */
function EditorScreen({
  slot,
  onSlot,
  mode,
  onMode,
  onBrowse,
}: {
  slot: ToneSlot;
  onSlot: (slot: ToneSlot) => void;
  mode: EditorMode;
  onMode: (mode: EditorMode) => void;
  onBrowse: () => void;
}) {
  const name = readSynth80State(useInstanceState()).current.name;
  return (
    <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
      <EditorHeader
        patchName={name}
        slot={slot}
        onSlot={onSlot}
        onBrowse={onBrowse}
        mode={mode}
        onMode={onMode}
      />
      <EditorPage mode={mode} slot={slot} />
    </Box>
  );
}

export function Synth80View() {
  const [screen, setScreen] = useState<'editor' | 'browser'>('editor');
  // The tone being edited and the page stay as they were while the browser is open.
  const [slot, setSlot] = useState<ToneSlot>('upper');
  const [mode, setMode] = useState<EditorMode>('full');
  return (
    <ControlScreen title="Synth-80">
      {screen === 'browser' ? (
        <BrowserScreen onBack={() => setScreen('editor')} />
      ) : (
        <EditorScreen
          slot={slot}
          onSlot={setSlot}
          mode={mode}
          onMode={setMode}
          onBrowse={() => setScreen('browser')}
        />
      )}
    </ControlScreen>
  );
}
