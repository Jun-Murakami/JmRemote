import Box from '@mui/material/Box';
import Divider from '@mui/material/Divider';
import FormControlLabel from '@mui/material/FormControlLabel';
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import {
  enumIndex,
  enumNorm,
  isOn,
  useActiveInstance,
  useParam,
  ZeroHorizontalSlider,
} from '../../core';
import { monoFontFamily } from '../../design';
import {
  formatReleaseMs,
  parseReleaseMs,
  RELEASE_MARKS,
  releaseMsFromNorm,
  releaseNormFromMs,
} from './params';

// The bordered box under ZeroLimit's meters (ReleaseSection.tsx, its narrow layout): the
// Metering / Waveform switch, Single / Multi-band with the band count, then the release.

const BANDS = ['3', '4', '5'] as const;

function Segmented({
  options,
  selected,
  disabled,
  ariaLabel,
  onSelect,
}: {
  options: readonly string[];
  selected: number;
  disabled: boolean;
  ariaLabel: string;
  onSelect: (index: number) => void;
}) {
  return (
    <Box
      role="radiogroup"
      aria-label={ariaLabel}
      sx={{
        display: 'inline-flex',
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: 1,
        overflow: 'hidden',
        opacity: disabled ? 0.5 : 1,
      }}
    >
      {options.map((label, i) => {
        const active = i === selected;
        return (
          <Box
            key={label}
            component="button"
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => {
              if (!active) onSelect(i);
            }}
            sx={{
              all: 'unset',
              px: 1.25,
              minWidth: 26,
              height: 28,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '0.78rem',
              fontWeight: active ? 600 : 400,
              cursor: 'pointer',
              touchAction: 'manipulation',
              bgcolor: active ? 'primary.main' : 'transparent',
              color: active ? 'background.paper' : 'text.secondary',
            }}
          >
            {label}
          </Box>
        );
      })}
    </Box>
  );
}

export function ControlsPanel() {
  const { missing } = useActiveInstance();
  const mode = useParam('MODE');
  const bands = useParam('BAND_COUNT');
  const display = useParam('DISPLAY_MODE');
  const metering = useParam('METERING_MODE');
  const autoRelease = useParam('AUTO_RELEASE');
  const release = useParam('RELEASE_MS');
  const [editing, setEditing] = useState<string | null>(null);

  const multi = mode.param ? enumIndex(mode.param.value, 2) === 1 : true;
  const bandIndex = bands.param ? enumIndex(bands.param.value, BANDS.length) : 0;
  const waveform = display.param ? enumIndex(display.param.value, 2) === 1 : false;
  const auto = isOn(autoRelease.param?.value ?? 1);
  const ms = releaseMsFromNorm(release.param?.value ?? releaseNormFromMs(1));
  const releaseDisabled = missing || multi;

  // As the plugin: entering Waveform also sets the meters to Peak (the thin OUT bar shows peaks).
  const setDisplay = (index: number) => {
    display.commit(enumNorm(index, 2));
    if (index === 1) metering.commit(enumNorm(0, 3));
  };

  const commitTyped = () => {
    if (editing === null) return;
    const typed = parseReleaseMs(editing);
    setEditing(null);
    if (typed !== null) release.commit(releaseNormFromMs(typed));
  };

  return (
    <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1 }}>
      <Box sx={{ p: 1, display: 'flex', justifyContent: 'center' }}>
        <Segmented
          options={['Metering', 'Waveform']}
          selected={waveform ? 1 : 0}
          disabled={missing || !display.param}
          ariaLabel="Display"
          onSelect={setDisplay}
        />
      </Box>
      <Divider />
      <Box sx={{ p: 1, display: 'flex', alignItems: 'center', gap: 1, minHeight: 46 }}>
        <FormControlLabel
          control={
            <Switch
              checked={multi}
              disabled={missing || !mode.param}
              onChange={(e) => mode.commit(enumNorm(e.target.checked ? 1 : 0, 2))}
            />
          }
          label={multi ? 'Multi-band' : 'Single-band'}
          sx={{
            m: 0,
            color: multi ? 'primary.main' : 'text.primary',
            '& .MuiFormControlLabel-label': { fontSize: '0.875rem', fontWeight: multi ? 600 : 400 },
          }}
        />
        {multi && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
            <Typography variant="caption" sx={{ fontSize: '0.75rem', color: 'text.secondary' }}>
              Bands
            </Typography>
            <Segmented
              options={BANDS}
              selected={bandIndex}
              disabled={missing || !bands.param}
              ariaLabel="Bands"
              onSelect={(i) => bands.commit(enumNorm(i, BANDS.length))}
            />
          </Box>
        )}
      </Box>
      <Divider />
      {/* Single-band only: Multi-band forces the per-band auto release in the DSP. */}
      <Box
        sx={{
          p: 1,
          pb: 0.5,
          opacity: multi ? 0.4 : 1,
          transition: 'opacity 120ms',
          pointerEvents: releaseDisabled ? 'none' : 'auto',
        }}
      >
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <FormControlLabel
            control={
              <Switch
                checked={auto || multi}
                disabled={releaseDisabled || !autoRelease.param}
                onChange={(e) => autoRelease.commit(e.target.checked ? 1 : 0)}
              />
            }
            label={multi ? 'Auto (Multi-band)' : auto ? 'Auto Release' : 'Manual Release'}
            sx={{
              m: 0,
              color: auto || multi ? 'text.primary' : 'text.secondary',
              '& .MuiFormControlLabel-label': { fontSize: '0.875rem' },
            }}
          />
          <Box sx={{ display: 'flex', alignItems: 'center' }}>
            <Box
              component="input"
              type="text"
              inputMode="decimal"
              aria-label="Release"
              disabled={releaseDisabled || !release.param}
              value={editing ?? formatReleaseMs(ms)}
              onFocus={(e: React.FocusEvent<HTMLInputElement>) => {
                setEditing(formatReleaseMs(ms));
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
              ms
            </Typography>
          </Box>
        </Box>
        {/* Dimmed while the release is automatic (the time still sets the auto release's base). */}
        <Box sx={{ px: 0.5, opacity: auto || multi ? 0.5 : 1 }}>
          <ZeroHorizontalSlider
            position={release.param?.value ?? releaseNormFromMs(1)}
            marks={RELEASE_MARKS}
            disabled={releaseDisabled || !release.param}
            ariaLabel="Release"
            ariaValueText={`${formatReleaseMs(ms)} ms`}
            onBegin={release.begin}
            onChange={release.set}
            onEnd={release.end}
          />
        </Box>
      </Box>
    </Box>
  );
}
