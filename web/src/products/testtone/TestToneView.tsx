import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Paper from '@mui/material/Paper';
import {
  ControlScreen,
  type ParamControl,
  useActiveInstance,
  useInstanceStateValue,
  useParam,
} from '../../core';
import { PresetSlider } from './PresetSlider';
import {
  FREQ,
  FREQ_MAX,
  FREQ_MIN,
  FREQ_PRESETS,
  formatDbfs,
  formatFrequency,
  LEVEL,
  LEVEL_MAX,
  LEVEL_MIN,
  LEVEL_PRESETS,
  parseFrequency,
  parseNumber,
  readTestToneState,
  TONE_TYPES,
} from './params';

// TestTone on the phone: the plugin window (webui/src/App.tsx) with larger targets. The first
// row has the source (Sine / Pink Noise), the channel switches (L / R, or a single M on a mono
// bus) and ON / OFF; a narrow (portrait) screen gives ON / OFF a full-width row of its own.
// Frequency (disabled for pink noise) and Level follow, each with its presets.

const ROW_H = 40;
/** Narrower than this, ON / OFF goes on its own row. */
const ONE_ROW = '@media (min-width: 560px)';

const isOn = (c: ParamControl) => (c.param?.value ?? 0) >= 0.5;

function Segment({
  label,
  selected,
  role,
  divider,
  width,
  onClick,
}: {
  label: string;
  selected: boolean;
  role: 'radio' | 'switch';
  divider: boolean;
  width?: number;
  onClick: () => void;
}) {
  return (
    <ButtonBase
      role={role}
      aria-checked={selected}
      onClick={onClick}
      sx={{
        width,
        px: width ? 0 : 1.75,
        height: '100%',
        fontSize: '0.85rem',
        fontWeight: selected ? 700 : 400,
        bgcolor: selected ? 'primary.main' : 'transparent',
        color: selected
          ? 'background.paper'
          : role === 'switch'
            ? 'text.disabled'
            : 'text.secondary',
        borderRight: divider ? '1px solid' : 'none',
        borderColor: 'divider',
        touchAction: 'manipulation',
      }}
    >
      {label}
    </ButtonBase>
  );
}

function SegmentGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <Box
      role={label === 'Tone source' ? 'radiogroup' : 'group'}
      aria-label={label}
      sx={{
        display: 'inline-flex',
        height: ROW_H,
        flexShrink: 0,
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: 1,
        overflow: 'hidden',
        bgcolor: 'background.paper',
      }}
    >
      {children}
    </Box>
  );
}

export function TestToneView() {
  const { missing } = useActiveInstance();
  const toneType = useParam('TONE_TYPE');
  const frequency = useParam('FREQUENCY');
  const level = useParam('DBFS');
  const on = useParam('ON');
  const chL = useParam('CH_L');
  const chR = useParam('CH_R');
  const { numChannels } = readTestToneState({ numChannels: useInstanceStateValue('numChannels') });

  const toneIdx = (toneType.param?.value ?? 0) >= 0.5 ? 1 : 0;
  const pinkNoise = toneIdx === 1;
  const output = isOn(on);
  const channels =
    numChannels === 1
      ? [{ id: 'M', control: chL }]
      : [
          { id: 'L', control: chL },
          { id: 'R', control: chR },
        ];

  const onOff = (
    <ButtonBase
      aria-pressed={output}
      aria-label={output ? 'Output on' : 'Output off'}
      disabled={missing || on.param === undefined}
      onClick={() => on.commit(output ? 0 : 1)}
      sx={{
        height: ROW_H + 4,
        minWidth: 100,
        borderRadius: 1,
        border: '1px solid',
        borderColor: output ? 'error.main' : 'divider',
        bgcolor: output ? 'error.main' : 'transparent',
        color: output ? 'background.paper' : 'text.primary',
        fontSize: '1rem',
        fontWeight: 700,
        letterSpacing: 1,
        touchAction: 'manipulation',
      }}
    >
      {output ? 'ON' : 'OFF'}
    </ButtonBase>
  );

  return (
    <ControlScreen title="TestTone">
      <Paper
        elevation={2}
        sx={{
          p: 2,
          display: 'flex',
          flexDirection: 'column',
          gap: 2.5,
          opacity: missing ? 0.6 : 1,
          pointerEvents: missing ? 'none' : 'auto',
        }}
      >
        <Box
          sx={{
            display: 'flex',
            flexDirection: 'column',
            gap: 1.5,
            [ONE_ROW]: { flexDirection: 'row', alignItems: 'center' },
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flex: 1 }}>
            <SegmentGroup label="Tone source">
              {TONE_TYPES.map((t, i) => (
                <Segment
                  key={t}
                  label={t}
                  role="radio"
                  selected={toneIdx === i}
                  divider={false}
                  onClick={() => toneType.commit(i / (TONE_TYPES.length - 1))}
                />
              ))}
            </SegmentGroup>
            <Box sx={{ flex: 1 }} />
            <SegmentGroup label="Channels">
              {channels.map((c, i) => (
                <Segment
                  key={c.id}
                  label={c.id}
                  role="switch"
                  width={44}
                  selected={isOn(c.control)}
                  divider={i < channels.length - 1}
                  onClick={() => c.control.commit(isOn(c.control) ? 0 : 1)}
                />
              ))}
            </SegmentGroup>
          </Box>
          <Box
            sx={{ display: 'flex', '& > *': { flex: 1 }, [ONE_ROW]: { '& > *': { flex: 'none' } } }}
          >
            {onOff}
          </Box>
        </Box>

        <PresetSlider
          label="Frequency"
          control={frequency}
          unit="Hz"
          min={FREQ_MIN}
          max={FREQ_MAX}
          toNorm={FREQ.toNorm}
          fromNorm={FREQ.fromNorm}
          format={formatFrequency}
          parse={parseFrequency}
          presets={FREQ_PRESETS}
          disabled={pinkNoise}
        />
        <PresetSlider
          label="Level"
          control={level}
          unit="dB"
          min={LEVEL_MIN}
          max={LEVEL_MAX}
          toNorm={LEVEL.toNorm}
          fromNorm={LEVEL.fromNorm}
          format={formatDbfs}
          parse={parseNumber}
          presets={LEVEL_PRESETS}
        />
      </Paper>
    </ControlScreen>
  );
}
