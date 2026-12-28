import Box from '@mui/material/Box';
import { useState } from 'react';
import {
  ControlScreen,
  PageSlide,
  useActiveInstance,
  useInstanceState,
  useInvokeCommand,
  useStartInPresets,
} from '../../core';
import { BrowserScreen } from '../presetBrowser/BrowserScreen';
import { TEXT_MUTED } from '../presetBrowser/parts';
import { SYNTH81Z_BROWSER_THEME, useSynth81zBrowser, useSynth81zPartVoicePicker } from './browser';
import { AlgPage } from './editor/AlgPage';
import { EditorHeader } from './editor/EditorHeader';
import { FullEditor, PerformanceNotice } from './editor/FullEditor';
import { type EditorPage, opOfPage } from './editor/modes';
import { EffectPage, GlobalPage, LfoPage, OpPage } from './editor/pages';
import { MixerPage, useMixerState } from './mixer/MixerPage';
import { OptionPage } from './mixer/OptionPage';
import { kindOfMode, readSynth81zState } from './state';

// Synth81Z on the phone: the editor (the loaded voice's or performance's name on top; a tap opens
// the preset browser; the SINGLE / PERFORMANCE tabs switch the mode) and the preset browser as a
// screen of its own: the list of the plugin's current mode (Voices in SINGLE, Performances in
// PERFORMANCE). Opened from the preset name in the plugin list, it starts in the browser.

function Synth81zBrowser({ onBack }: { onBack: () => void }) {
  const { view, kind, b } = useSynth81zBrowser();
  // No SINGLE / PERFORMANCE switch here: the editor's header has the mode tabs.
  return (
    <BrowserScreen
      b={b}
      theme={SYNTH81Z_BROWSER_THEME}
      caption={kind === 'performance' ? 'PERF' : 'VOICE'}
      restoreEpoch={view.mode}
      onBack={onBack}
    />
  );
}

/** PERFORMANCE: the mixer or its options. */
function MixerPageView({
  page,
  onPickVoice,
}: {
  page: 'mixer' | 'option';
  onPickVoice: (part: number) => void;
}) {
  const current = useMixerState();
  // SINGLE has no mixer: the page keeps the last one while it makes way for the voice's page.
  const [last, setLast] = useState(current);
  if (current && current !== last) setLast(current);
  const mixer = current ?? last;
  if (!mixer) {
    return (
      <PerformanceNotice reason="the plugin has not sent its mixer yet (an older plugin version?)." />
    );
  }
  return page === 'option' ? (
    <OptionPage mixer={mixer} />
  ) : (
    <MixerPage mixer={mixer} onOpenBrowser={onPickVoice} />
  );
}

/** The mixer's "Open Browser": the Voice browser picks part `part`'s voice, then closes. */
function Synth81zPartVoicePicker({ part, onBack }: { part: number; onBack: () => void }) {
  const b = useSynth81zPartVoicePicker(part, onBack);
  return (
    <BrowserScreen
      b={b}
      theme={SYNTH81Z_BROWSER_THEME}
      caption={`PART ${part + 1}`}
      onBack={onBack}
      headerExtra={
        <Box sx={{ ml: 'auto', fontSize: 11, color: TEXT_MUTED, whiteSpace: 'nowrap' }}>
          Tap a voice to load it
        </Box>
      }
    />
  );
}

/** The panel in Full mode or one of the pages (MIXER and OPTION: PERFORMANCE's). */
function EditorPageView({
  page,
  onPickVoice,
}: {
  page: EditorPage;
  onPickVoice: (part: number) => void;
}) {
  const op = opOfPage(page);
  if (op !== null) return <OpPage op={op} />;
  switch (page) {
    case 'alg':
      return <AlgPage />;
    case 'lfo':
      return <LfoPage />;
    case 'global':
      return <GlobalPage />;
    case 'effect':
      return <EffectPage />;
    case 'mixer':
    case 'option':
      return <MixerPageView page={page} onPickVoice={onPickVoice} />;
    default:
      return <FullEditor />;
  }
}

/** The editor: the bar with the loaded preset's name, the mode and page tabs over the panel. */
function EditorScreen({
  onBrowse,
  onPickVoice,
  singlePage,
  performancePage,
  onSinglePage,
  onPerformancePage,
}: {
  onBrowse: () => void;
  onPickVoice: (part: number) => void;
  singlePage: EditorPage;
  performancePage: EditorPage;
  onSinglePage: (page: EditorPage) => void;
  onPerformancePage: (page: EditorPage) => void;
}) {
  const view = readSynth81zState(useInstanceState());
  const performance = view.mode === 'performance';
  const page = performance ? performancePage : singlePage;
  const onPage = performance ? onPerformancePage : onSinglePage;
  const { missing } = useActiveInstance();
  const invoke = useInvokeCommand();
  return (
    <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
      <EditorHeader
        mode={view.mode}
        name={view[kindOfMode(view.mode)].current.name}
        disabled={missing}
        onBrowse={onBrowse}
        onMode={(mode) => {
          if (!missing) invoke({ command: 'synth81z.selectMode', args: { mode } });
        }}
        page={page}
        onPage={onPage}
      />
      <PageSlide page={page}>
        {(shown) => <EditorPageView page={shown} onPickVoice={onPickVoice} />}
      </PageSlide>
    </Box>
  );
}

export function Synth81zView() {
  // The editor, the browser of the current mode, or the Voice browser picking a part's voice.
  const [screen, setScreen] = useState<'editor' | 'browser' | { pickPart: number }>(
    useStartInPresets() ? 'browser' : 'editor',
  );
  // The pages stay as they were while the browser is open, one for each mode.
  const [singlePage, setSinglePage] = useState<EditorPage>('full');
  const [performancePage, setPerformancePage] = useState<EditorPage>('mixer');
  return (
    <ControlScreen title="Synth81Z">
      {screen === 'browser' ? (
        <Synth81zBrowser onBack={() => setScreen('editor')} />
      ) : typeof screen === 'object' ? (
        <Synth81zPartVoicePicker part={screen.pickPart} onBack={() => setScreen('editor')} />
      ) : (
        <EditorScreen
          onBrowse={() => setScreen('browser')}
          onPickVoice={(part) => setScreen({ pickPart: part })}
          singlePage={singlePage}
          performancePage={performancePage}
          onSinglePage={setSinglePage}
          onPerformancePage={setPerformancePage}
        />
      )}
    </ControlScreen>
  );
}
