import Box from '@mui/material/Box';
import { useCallback } from 'react';
import {
  ControlScreen,
  enumIndex,
  enumNorm,
  useActiveInstance,
  useInstanceStateValue,
  useLevelFieldIndex,
  useParam,
} from '../../core';
import type { JsonObject } from '../../protocol/types';
import { RefLevelControl } from './RefLevelControl';
import { readTinyVuState } from './state';
import { ThemeSwitch } from './ThemeSwitch';
import { VuMeterPanel } from './VuMeterPanel';

// REFERENCE_LEVEL as the plugin declares it (PluginProcessor::createParameterLayout); the
// snapshot's minReal / maxReal win when present.
const REF_MIN = -24;
const REF_MAX = 0;
const REF_STEP = 1;

/**
 * TinyVU on the phone: the plugin window as is. The Reference Level box and the Dark / Light
 * switch in the middle of the title row, then the meter panel with one dial (mono bus) or L and R
 * dials side by side (in every orientation), as large as the screen allows, the panel in the
 * vertical middle of the screen). The needles run on the phone from the plugin's RMS
 * levels with the plugin's ballistics; tap a peak lamp to reset it (on this phone only, as each
 * plugin window keeps its own).
 */
export function TinyVuView() {
  const { missing } = useActiveInstance();
  const ref = useParam('REFERENCE_LEVEL');
  const theme = useParam('THEME');
  const numChannels = readTinyVuState({
    numChannels: useInstanceStateValue('numChannels'),
  } as JsonObject).numChannels;
  const fields = useLevelFieldIndex();

  const min = ref.param?.minReal ?? REF_MIN;
  const max = ref.param?.maxReal ?? REF_MAX;
  const span = max - min;
  const refDb =
    ref.param && span > 0 ? Math.round((min + ref.param.value * span) / REF_STEP) * REF_STEP : -18;
  const toNorm = useCallback((db: number) => (span > 0 ? (db - min) / span : 0), [min, span]);

  const themeCount = theme.param?.labels?.length ?? 2;
  const dark = theme.param ? enumIndex(theme.param.value, themeCount) === 0 : true;

  const { begin, set, end, commit } = ref;
  const onGestureValue = useCallback((db: number) => set(toNorm(db)), [set, toNorm]);
  const onCommit = useCallback((db: number) => commit(toNorm(db)), [commit, toNorm]);
  const commitTheme = theme.commit;
  const onTheme = useCallback(
    (isDark: boolean) => commitTheme(enumNorm(isDark ? 0 : 1, themeCount)),
    [commitTheme, themeCount],
  );

  return (
    <ControlScreen title="TinyVU">
      <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 1.5,
            flexShrink: 0,
          }}
        >
          <RefLevelControl
            value={refDb}
            min={min}
            max={max}
            step={REF_STEP}
            disabled={missing || !ref.param}
            onGestureBegin={begin}
            onGestureValue={onGestureValue}
            onGestureEnd={end}
            onCommit={onCommit}
          />
          <ThemeSwitch dark={dark} disabled={missing || !theme.param} onChange={onTheme} />
        </Box>
        <Box sx={{ flex: 1, minHeight: 0 }}>
          <VuMeterPanel
            mono={numChannels === 1}
            referenceDb={refDb}
            theme={dark ? 'dark' : 'light'}
            leftIndex={fields.rmsDbL}
            rightIndex={fields.rmsDbR}
          />
        </Box>
      </Box>
    </ControlScreen>
  );
}
