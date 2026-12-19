// The editor's top bar, after the plugin's PresetBar: the cyan PATCH bar with the patch name (a
// tap opens the preset browser) and the UPPER / LOWER TONE tabs choosing the tone the panel edits.
// In Whole mode Lower does not sound: its tab says so, as the plugin's does.
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { useParam } from '../../../core';
import { monoFontFamily } from '../../../design';
import { Icon } from '../icons';
import { GLOBAL, type ToneSlot } from '../params';
import { KEY_MODE_WHOLE, keyModeIndex } from './model';
import { LOWER_STRIP, PATCH_STRIP, UPPER_STRIP } from './panel';

const INK = '#192229';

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

export function EditorHeader({
  patchName,
  slot,
  onSlot,
  onBrowse,
}: {
  patchName: string;
  slot: ToneSlot;
  onSlot: (slot: ToneSlot) => void;
  onBrowse: () => void;
}) {
  const whole = keyModeIndex(useParam(GLOBAL.KEY_MODE).param?.value) === KEY_MODE_WHOLE;
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        px: 1,
        py: 0.75,
        borderRadius: 1,
        bgcolor: PATCH_STRIP,
        color: INK,
        flexShrink: 0,
      }}
    >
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
            fontFamily: monoFontFamily,
            fontSize: 16,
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
    </Box>
  );
}
