import Box from '@mui/material/Box';
import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { isOn, useActiveInstance, useParam, ZeroHorizontalSlider } from '../../core';
import { monoFontFamily } from '../../design';
import {
  formatLpfFreq,
  LPF_MARKS,
  lpfFreqFromNorm,
  lpfFreqToSlider,
  lpfNormFromFreq,
  lpfSliderToFreq,
  parseLpfFreq,
} from './curves';

/**
 * The Low Pass Filter box of MixCompare's plugin window (Controls.tsx): the on/off switch, the
 * cutoff as text (tap to type, e.g. "2k" or "800"), and the slider with 500 Hz in the middle.
 * The cutoff stays adjustable while the filter is off, as in the plugin.
 */
export function LpfControl() {
  const { missing } = useActiveInstance();
  const enabled = useParam('LPF_ENABLED');
  const freq = useParam('LPF_FREQ');
  const [editing, setEditing] = useState<string | null>(null);

  const on = isOn(enabled.param?.value ?? 0);
  const hz = lpfFreqFromNorm(freq.param?.value ?? 1, freq.param);
  const freqDisabled = missing || freq.param === undefined;

  const commitTyped = () => {
    if (editing === null) return;
    const typed = parseLpfFreq(editing);
    setEditing(null);
    if (typed !== null) freq.commit(lpfNormFromFreq(typed, freq.param));
  };

  return (
    <Box sx={{ border: 1, borderColor: 'text.secondary', borderRadius: 1, p: 1, pb: 0.5 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <FormControlLabel
          control={
            <Switch
              size="small"
              checked={on}
              disabled={missing || enabled.param === undefined}
              onChange={(e) => enabled.commit(e.target.checked ? 1 : 0)}
            />
          }
          label="Low Pass Filter"
          sx={{
            m: 0,
            color: on ? 'text.primary' : 'text.secondary',
            '& .MuiFormControlLabel-label': { fontSize: '0.875rem' },
          }}
        />
        <Box sx={{ display: 'flex', alignItems: 'center' }}>
          <Box
            component="input"
            type="text"
            aria-label="Low pass cutoff"
            disabled={freqDisabled}
            value={editing ?? formatLpfFreq(hz)}
            onFocus={(e: React.FocusEvent<HTMLInputElement>) => {
              setEditing(Math.round(hz).toString());
              e.currentTarget.select();
            }}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEditing(e.target.value)}
            onBlur={commitTyped}
            onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
              if (e.key === 'Enter') e.currentTarget.blur();
              if (e.key === 'Escape') {
                setEditing(null);
                e.currentTarget.blur();
              }
            }}
            sx={{
              width: 64,
              p: '2px 4px',
              fontFamily: monoFontFamily,
              fontSize: '0.875rem',
              textAlign: 'right',
              color: 'text.primary',
              bgcolor: 'transparent',
              border: 'none',
              borderBottom: '1px solid transparent',
              outline: 'none',
              '&:focus': { borderBottomColor: 'primary.main' },
            }}
          />
          <Typography variant="body2" sx={{ ml: 0.5 }}>
            Hz
          </Typography>
        </Box>
      </Box>
      <Box sx={{ px: 0.5 }}>
        <ZeroHorizontalSlider
          position={lpfFreqToSlider(hz)}
          marks={LPF_MARKS}
          disabled={freqDisabled}
          ariaLabel="Low pass cutoff"
          ariaValueText={`${formatLpfFreq(hz)} Hz`}
          onBegin={freq.begin}
          onChange={(pos) => freq.set(lpfNormFromFreq(lpfSliderToFreq(pos), freq.param))}
          onEnd={freq.end}
        />
      </Box>
    </Box>
  );
}
