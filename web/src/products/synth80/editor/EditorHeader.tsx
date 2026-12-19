// The editor's top bar, after the plugin's PresetBar: the cyan PATCH bar with the patch name (a
// tap opens the preset browser) and the UPPER / LOWER TONE tabs choosing the tone the panel edits.
// In Whole mode Lower does not sound: its tab says so, as the plugin's does.
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { useParam } from '../../../core';
import { monoFontFamily } from '../../../design';
import { Icon } from '../../presetBrowser/icons';
import { GLOBAL, type ToneSlot } from '../params';
import { KEY_MODE_WHOLE, keyModeIndex } from './model';
import { EDITOR_MODES, type EditorMode } from './modes';
import { LOWER_STRIP, PATCH_STRIP, UPPER_STRIP } from './panel';

const INK = '#192229';
/** The plugin's PATCH_DARK, the colour of the patch name. */
const PATCH_NAME_INK = '#1a2126';

function ToneTab({
  slot,
  active,
  silent,
  onClick,
}: {
  slot: ToneSlot;
  active: boolean;
  silent: boolean;
  onClick: () => void;
}) {
  const title = slot === 'lower' ? 'LOWER' : 'UPPER';
  return (
    <ButtonBase
      role="tab"
      aria-selected={active}
      aria-label={`${title} tone`}
      onClick={onClick}
      sx={{
        flexDirection: 'column',
        alignItems: 'flex-start',
        justifyContent: 'center',
        // A phone in portrait keeps the patch name readable: "UPPER" without "TONE".
        width: { xs: 66, sm: 98 },
        height: 38,
        px: 1,
        borderRadius: '4px',
        bgcolor: slot === 'lower' ? LOWER_STRIP : UPPER_STRIP,
        color: INK,
        opacity: active ? 1 : 0.7,
        boxShadow: active ? 'inset 0 -3px 0 rgba(25,34,41,0.55)' : 'none',
        transition: 'opacity 120ms ease',
      }}
    >
      <Box
        component="span"
        sx={{
          fontSize: 10.5,
          fontWeight: 700,
          letterSpacing: '0.08em',
          lineHeight: 1.1,
          textDecoration: silent ? 'line-through' : 'none',
          whiteSpace: 'nowrap',
        }}
      >
        {title}
        <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
          {' TONE'}
        </Box>
      </Box>
      <Box
        component="span"
        sx={{
          fontSize: 8.5,
          fontWeight: 600,
          letterSpacing: '0.08em',
          lineHeight: 1.1,
          color: silent ? '#5a656c' : '#0f6f9a',
          whiteSpace: 'nowrap',
        }}
      >
        {silent ? 'WHOLE' : active ? 'EDIT' : '\u00a0'}
        {silent && (
          <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
            {' MODE'}
          </Box>
        )}
      </Box>
    </ButtonBase>
  );
}

/** Wide enough to put the mode tabs on the PATCH bar's row (else they get a row of their own). */
const INLINE_MODES = '@media (min-width: 800px)';

/** FULL / MOD / ...: which view of the panel the editor shows. */
function ModeTabs({
  mode,
  onMode,
  sx,
}: {
  mode: EditorMode;
  onMode: (mode: EditorMode) => void;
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
        border: '1px solid rgba(25,34,41,0.55)',
        ...sx,
      }}
    >
      {EDITOR_MODES.map((m, i) => {
        const on = m.mode === mode;
        return (
          <ButtonBase
            key={m.mode}
            role="tab"
            aria-selected={on}
            onClick={() => onMode(m.mode)}
            sx={{
              minWidth: 44,
              height: 30,
              px: 0.75,
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: '0.08em',
              color: on ? PATCH_STRIP : INK,
              bgcolor: on ? INK : 'transparent',
              borderLeft: i === 0 ? 'none' : '1px solid rgba(25,34,41,0.35)',
            }}
          >
            {m.label}
          </ButtonBase>
        );
      })}
    </Box>
  );
}

export function EditorHeader({
  patchName,
  slot,
  onSlot,
  onBrowse,
  mode,
  onMode,
}: {
  patchName: string;
  slot: ToneSlot;
  onSlot: (slot: ToneSlot) => void;
  onBrowse: () => void;
  mode: EditorMode;
  onMode: (mode: EditorMode) => void;
}) {
  const whole = keyModeIndex(useParam(GLOBAL.KEY_MODE).param?.value) === KEY_MODE_WHOLE;
  return (
    <Box
      sx={{
        borderRadius: 1,
        bgcolor: PATCH_STRIP,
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
          sx={{ fontSize: 10.5, fontWeight: 700, letterSpacing: '0.1em', flexShrink: 0 }}
        >
          PATCH
        </Box>
        <ButtonBase
          onClick={onBrowse}
          aria-label={`Patch ${patchName || 'not saved'}: open the preset browser`}
          sx={{
            flex: 1,
            minWidth: 0,
            height: 38,
            px: 1,
            gap: 0.5,
            justifyContent: 'flex-start',
            borderRadius: '4px',
            bgcolor: 'rgba(0,0,0,0.12)',
            border: '1px solid rgba(0,0,0,0.3)',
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
              color: PATCH_NAME_INK,
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {patchName || '—'}
          </Box>
          <Icon name="list" />
        </ButtonBase>
        <Box
          role="tablist"
          aria-label="Tone to edit"
          sx={{ display: 'flex', gap: 0.5, flexShrink: 0 }}
        >
          <ToneTab
            slot="upper"
            active={slot === 'upper'}
            silent={false}
            onClick={() => onSlot('upper')}
          />
          <ToneTab
            slot="lower"
            active={slot === 'lower'}
            silent={whole}
            onClick={() => onSlot('lower')}
          />
        </Box>
        <ModeTabs
          mode={mode}
          onMode={onMode}
          sx={{ display: 'none', [INLINE_MODES]: { display: 'flex' } }}
        />
      </Box>
      {/* A phone in portrait: the mode tabs on a row of their own. */}
      <ModeTabs
        mode={mode}
        onMode={onMode}
        sx={{ alignSelf: 'flex-start', [INLINE_MODES]: { display: 'none' } }}
      />
    </Box>
  );
}
