import Box from '@mui/material/Box';
import { useState } from 'react';
import { ControlScreen, useActiveInstance, useInstanceState, useInvokeCommand } from '../../core';
import { BrowserScreen } from '../presetBrowser/BrowserScreen';
import { ACCENT, ACCENT_INK, TEXT_MUTED } from '../presetBrowser/parts';
import { SYNTH81Z_BROWSER_THEME, useSynth81zBrowser, useSynth81zPartVoicePicker } from './browser';
import { AlgPage } from './editor/AlgPage';
import { EditorHeader } from './editor/EditorHeader';
import { FullEditor, PerformanceNotice } from './editor/FullEditor';
import { type EditorPage, opOfPage } from './editor/modes';
import { EffectPage, GlobalPage, LfoPage, OpPage } from './editor/pages';
import { MixerPage, useMixerState } from './mixer/MixerPage';
import { OptionPage } from './mixer/OptionPage';
import { kindOfMode, readSynth81zState, type SynthMode } from './state';

// Synth81Z on the phone: the editor (the loaded voice's or performance's name on top; a tap opens
// the preset browser) and the preset browser as a screen of its own: the list of the plugin's
// current mode (Voices in SINGLE, Performances in PERFORMANCE) with the SINGLE / PERFORMANCE tabs
// next to the loaded preset.

const MODES: ReadonlyArray<{ value: SynthMode; label: string; short: string }> = [
  { value: 'single', label: 'SINGLE', short: 'SINGLE' },
  { value: 'performance', label: 'PERFORMANCE', short: 'PERF' },
];

/** The PresetBar's tabs: switches the plugin's mode (and so the list). */
function ModeSwitch({
  mode,
  disabled,
  onSelect,
}: {
  mode: SynthMode;
  disabled: boolean;
  onSelect: (mode: SynthMode) => void;
}) {
  return (
    <Box
      role="group"
      aria-label="Mode"
      sx={{
        display: 'inline-flex',
        flexShrink: 0,
        border: '1px solid rgba(255, 255, 255, 0.2)',
        borderRadius: '7px',
        overflow: 'hidden',
        ml: 'auto',
      }}
    >
      {MODES.map((m) => {
        const on = m.value === mode;
        return (
          <Box
            key={m.value}
            component="button"
            type="button"
            aria-pressed={on}
            aria-label={m.label}
            disabled={disabled}
            onClick={() => {
              if (!on) onSelect(m.value);
            }}
            sx={{
              height: 30,
              px: 1.25,
              border: 0,
              bgcolor: on ? ACCENT : 'transparent',
              color: on ? ACCENT_INK : TEXT_MUTED,
              fontFamily: 'inherit',
              fontSize: 11,
              fontWeight: 600,
              letterSpacing: '0.1em',
              cursor: on ? 'default' : 'pointer',
              touchAction: 'manipulation',
              '&:disabled': { opacity: 0.4, cursor: 'default' },
              '& .short': { display: 'none' },
              // A narrow phone: "PERF" keeps room for the preset's name.
              '@media (max-width: 479px)': {
                '& .long': { display: 'none' },
                '& .short': { display: 'inline' },
              },
            }}
          >
            <span className="long">{m.label}</span>
            <span className="short">{m.short}</span>
          </Box>
        );
      })}
    </Box>
  );
}

function Synth81zBrowser({ onBack }: { onBack: () => void }) {
  const { view, kind, b, invoke, disabled } = useSynth81zBrowser();
  return (
    <BrowserScreen
      b={b}
      theme={SYNTH81Z_BROWSER_THEME}
      caption={kind === 'performance' ? 'PERF' : 'VOICE'}
      restoreEpoch={view.mode}
      onBack={onBack}
      headerExtra={
        <ModeSwitch
          mode={view.mode}
          disabled={disabled}
          onSelect={(mode) => invoke({ command: 'synth81z.selectMode', args: { mode } })}
        />
      }
    />
  );
}

/** PERFORMANCE: the mixer, its options or the effects. */
function PerformancePageView({
  page,
  onPickVoice,
}: {
  page: EditorPage;
  onPickVoice: (part: number) => void;
}) {
  const mixer = useMixerState();
  if (page === 'effect') return <EffectPage />;
  if (!mixer) {
    return (
      <PerformanceNotice shared="the plugin has not sent its mixer yet (an older plugin version?)." />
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

/** The panel in Full mode or one of the pages. */
function EditorPageView({
  page,
  performance,
  onPickVoice,
}: {
  page: EditorPage;
  performance: boolean;
  onPickVoice: (part: number) => void;
}) {
  if (performance) return <PerformancePageView page={page} onPickVoice={onPickVoice} />;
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
      <EditorPageView page={page} performance={performance} onPickVoice={onPickVoice} />
    </Box>
  );
}

export function Synth81zView() {
  // The editor, the browser of the current mode, or the Voice browser picking a part's voice.
  const [screen, setScreen] = useState<'editor' | 'browser' | { pickPart: number }>('editor');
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
