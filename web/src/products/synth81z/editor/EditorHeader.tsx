// The editor's top bar, after Synth81Z's PresetBar: the red bar with the voice (SINGLE) or the
// performance (PERFORMANCE) name — a tap opens the preset browser — and the SINGLE / PERFORMANCE
// tabs that switch the plugin's mode.
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { monoFontFamily } from '../../../design';
import { Icon } from '../../presetBrowser/icons';
import type { SynthMode } from '../state';
import { VOICE_STRIP } from './labels';

/** The plugin's PATCH_DARK: the bar's text and the name. */
const INK = '#1a2126';
const ACTIVE_TAB = '#d0d8dd';
const INACTIVE_TAB = '#b8c2c7';

const MODES: ReadonlyArray<{ value: SynthMode; label: string; short: string }> = [
  { value: 'single', label: 'SINGLE', short: 'SINGLE' },
  { value: 'performance', label: 'PERFORMANCE', short: 'PERF' },
];

/** The plugin's mode tabs (the active one light, the other sunk a little). */
function ModeTabs({
  mode,
  disabled,
  onSelect,
}: {
  mode: SynthMode;
  disabled: boolean;
  onSelect: (mode: SynthMode) => void;
}) {
  return (
    <Box role="tablist" aria-label="Mode" sx={{ display: 'flex', gap: 0.5, flexShrink: 0 }}>
      {MODES.map((m) => {
        const on = m.value === mode;
        return (
          <ButtonBase
            key={m.value}
            role="tab"
            aria-selected={on}
            aria-label={m.label}
            disabled={disabled}
            onClick={() => {
              if (!on) onSelect(m.value);
            }}
            sx={{
              height: 38,
              px: 1.25,
              borderRadius: '6px',
              border: '1px solid',
              borderColor: on ? INK : '#8c979d',
              bgcolor: on ? ACTIVE_TAB : INACTIVE_TAB,
              color: INK,
              opacity: on ? 1 : 0.85,
              boxShadow: on ? 'inset 0 -3px 0 rgba(216,35,50,0.85)' : 'none',
              fontSize: 10.5,
              fontWeight: 700,
              letterSpacing: '0.14em',
              '&.Mui-disabled': { opacity: 0.4 },
              '& .short': { display: 'none' },
              // A narrow phone: "PERF" keeps room for the name.
              '@media (max-width: 479px)': {
                px: 1,
                letterSpacing: '0.08em',
                '& .long': { display: 'none' },
                '& .short': { display: 'inline' },
              },
            }}
          >
            <span className="long">{m.label}</span>
            <span className="short">{m.short}</span>
          </ButtonBase>
        );
      })}
    </Box>
  );
}

export function EditorHeader({
  mode,
  name,
  disabled,
  onBrowse,
  onMode,
}: {
  mode: SynthMode;
  /** The loaded voice's (SINGLE) or performance's (PERFORMANCE) name. */
  name: string;
  disabled: boolean;
  onBrowse: () => void;
  onMode: (mode: SynthMode) => void;
}) {
  const caption = mode === 'performance' ? 'PERF' : 'VOICE';
  return (
    <Box
      sx={{
        borderRadius: 1,
        bgcolor: VOICE_STRIP,
        color: INK,
        flexShrink: 0,
        px: 1,
        py: 0.75,
        display: 'flex',
        alignItems: 'center',
        gap: 1,
      }}
    >
      <Box
        component="span"
        sx={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.1em', flexShrink: 0 }}
      >
        {caption}
      </Box>
      <ButtonBase
        onClick={onBrowse}
        aria-label={`${mode === 'performance' ? 'Performance' : 'Voice'} ${name || 'not saved'}: open the preset browser`}
        sx={{
          flex: 1,
          minWidth: 0,
          height: 38,
          px: 1,
          gap: 0.5,
          justifyContent: 'flex-start',
          borderRadius: '6px',
          bgcolor: 'rgba(255,255,255,0.18)',
          border: `1px solid ${INK}`,
          color: INK,
        }}
      >
        <Box
          component="span"
          sx={{
            flex: 1,
            minWidth: 0,
            textAlign: 'left',
            // As the plugin's PresetBar (FileNameDisplay): Red Hat Mono 15px, semi-bold.
            fontFamily: monoFontFamily,
            fontSize: 15,
            fontWeight: 600,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {name || '—'}
        </Box>
        <Icon name="list" />
      </ButtonBase>
      <ModeTabs mode={mode} disabled={disabled} onSelect={onMode} />
    </Box>
  );
}
