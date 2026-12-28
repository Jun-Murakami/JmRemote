import Box from '@mui/material/Box';
import { useState } from 'react';
import { ControlScreen, PageSlide, useInstanceState, useStartInPresets } from '../../core';
import { BrowserScreen } from '../presetBrowser/BrowserScreen';
import { SYNTH80_BROWSER_THEME } from '../presetBrowser/parts';
import { useSynth80Browser } from './browser';
import { EditorHeader } from './editor/EditorHeader';
import { FullEditor } from './editor/FullEditor';
import { ModPage } from './editor/ModPage';
import type { EditorMode } from './editor/modes';
import { EffectPage, GlobalPage, VcaPage, VcfPage, VcoPage } from './editor/pages';
import { ValueEntryOptionsContext } from './editor/panel';
import type { ToneSlot } from './params';
import { readSynth80State } from './state';

// Synth-80 on the phone: the editor (its patch name always on top; a tap opens the preset browser)
// and the preset browser as a screen of its own (the shared browser of presetBrowser/, with LOAD TO
// and the MODE chips). Opened from the preset name in the plugin list, it starts in the browser.

/** The value box also takes the MKS-80 panel's 0-100 (the plugin's default entry mode). */
const SYNTH80_ENTRY = { panelValues: true };

function Synth80Browser({ onBack }: { onBack: () => void }) {
  const b = useSynth80Browser();
  return <BrowserScreen b={b} theme={SYNTH80_BROWSER_THEME} caption="PATCH" onBack={onBack} />;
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
      <ValueEntryOptionsContext.Provider value={SYNTH80_ENTRY}>
        <PageSlide page={mode}>{(shown) => <EditorPage mode={shown} slot={slot} />}</PageSlide>
      </ValueEntryOptionsContext.Provider>
    </Box>
  );
}

export function Synth80View() {
  const [screen, setScreen] = useState<'editor' | 'browser'>(
    useStartInPresets() ? 'browser' : 'editor',
  );
  // The tone being edited and the page stay as they were while the browser is open.
  const [slot, setSlot] = useState<ToneSlot>('upper');
  const [mode, setMode] = useState<EditorMode>('full');
  return (
    <ControlScreen title="Synth-80">
      {screen === 'browser' ? (
        <Synth80Browser onBack={() => setScreen('editor')} />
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
