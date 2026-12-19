import Box from '@mui/material/Box';
import { ControlScreen } from '../../core';
import { BrowserScreen } from '../presetBrowser/BrowserScreen';
import { ACCENT, ACCENT_INK, TEXT_MUTED } from '../presetBrowser/parts';
import { SYNTH81Z_BROWSER_THEME, useSynth81zBrowser } from './browser';
import type { SynthMode } from './state';

// Synth81Z on the phone: the preset browser of the plugin's current mode (Voices in SINGLE,
// Performances in PERFORMANCE), with the plugin's SINGLE / PERFORMANCE tabs next to the loaded
// preset. The editor comes on top of this later; for now the browser is the screen.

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

function Synth81zBrowser() {
  const { view, kind, b, invoke, disabled } = useSynth81zBrowser();
  return (
    <BrowserScreen
      b={b}
      theme={SYNTH81Z_BROWSER_THEME}
      caption={kind === 'performance' ? 'PERF' : 'VOICE'}
      restoreEpoch={view.mode}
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

export function Synth81zView() {
  return (
    <ControlScreen title="Synth81Z">
      <Synth81zBrowser />
    </ControlScreen>
  );
}
