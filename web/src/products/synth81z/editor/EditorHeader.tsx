// The editor's top bar, after Synth81Z's PresetBar: the red bar with the voice (SINGLE) or the
// performance (PERFORMANCE) name — a tap opens the preset browser — the SINGLE / PERFORMANCE
// tabs that switch the plugin's mode, and the page tabs (FULL / ALG / LFO / OP1..OP4 / GLOBAL /
// EFFECT): on the same row when wide, on a row of their own on a phone in portrait.
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { monoFontFamily } from '../../../design';
import { Icon } from '../../presetBrowser/icons';
import type { SynthMode } from '../state';
import { VOICE_STRIP } from './labels';
import { EDITOR_PAGES, type EditorPage, PERFORMANCE_PAGES } from './modes';

/** The plugin's PATCH_DARK: the bar's text and the name. */
const INK = '#1a2126';
const ACTIVE_TAB = '#d0d8dd';
const INACTIVE_TAB = '#b8c2c7';

const MODES: ReadonlyArray<{ value: SynthMode; label: string; short: string }> = [
  { value: 'single', label: 'SINGLE', short: 'SINGLE' },
  { value: 'performance', label: 'PERFORMANCE', short: 'PERF' },
];

/** Wide enough to put the page tabs on the name's row (else they get a row of their own). */
const INLINE_PAGES = '@media (min-width: 800px)';
/** "PERF" for PERFORMANCE: a narrow phone, or a row shared with the page tabs. */
const SHORT_MODES = '@media (max-width: 479px), (min-width: 800px) and (max-width: 1099px)';

/** FULL / ALG / ...: which view of the panel the editor shows. */
function PageTabs({
  pages,
  page,
  onPage,
  sx,
}: {
  pages: readonly { page: EditorPage; label: string }[];
  page: EditorPage;
  onPage: (page: EditorPage) => void;
  sx?: object;
}) {
  return (
    <Box
      role="tablist"
      aria-label="Editor page"
      sx={{
        display: 'flex',
        flexShrink: 0,
        borderRadius: '4px',
        overflow: 'hidden',
        border: `1px solid ${INK}`,
        ...sx,
      }}
    >
      {pages.map((t, i) => {
        const on = t.page === page;
        return (
          <ButtonBase
            key={t.page}
            role="tab"
            aria-selected={on}
            onClick={() => onPage(t.page)}
            sx={{
              // A phone in portrait: the nine tabs share the row's width.
              flex: '1 1 auto',
              minWidth: 0,
              height: 30,
              px: '3px',
              fontSize: 10,
              fontWeight: 700,
              letterSpacing: '0.02em',
              color: on ? VOICE_STRIP : INK,
              bgcolor: on ? INK : 'transparent',
              borderLeft: i === 0 ? 'none' : '1px solid rgba(26,33,38,0.35)',
              [INLINE_PAGES]: {
                flex: '0 0 auto',
                minWidth: 38,
                px: '5px',
                fontSize: 10.5,
                letterSpacing: '0.06em',
              },
            }}
          >
            {t.label}
          </ButtonBase>
        );
      })}
    </Box>
  );
}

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
              // A narrow phone, or a row shared with the page tabs: "PERF" keeps room for the name.
              [SHORT_MODES]: {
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
  page,
  onPage,
}: {
  mode: SynthMode;
  /** The loaded voice's (SINGLE) or performance's (PERFORMANCE) name. */
  name: string;
  disabled: boolean;
  onBrowse: () => void;
  onMode: (mode: SynthMode) => void;
  page: EditorPage;
  onPage: (page: EditorPage) => void;
}) {
  const caption = mode === 'performance' ? 'PERF' : 'VOICE';
  // SINGLE edits the voice on its pages; PERFORMANCE shows the mixer's.
  const pages = mode === 'performance' ? PERFORMANCE_PAGES : EDITOR_PAGES;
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
        flexDirection: 'column',
        gap: 0.75,
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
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
        <PageTabs
          pages={pages}
          page={page}
          onPage={onPage}
          sx={{ display: 'none', [INLINE_PAGES]: { display: 'flex' } }}
        />
      </Box>
      {/* A phone in portrait: the page tabs on a row of their own. */}
      <PageTabs
        pages={pages}
        page={page}
        onPage={onPage}
        sx={{ [INLINE_PAGES]: { display: 'none' } }}
      />
    </Box>
  );
}
