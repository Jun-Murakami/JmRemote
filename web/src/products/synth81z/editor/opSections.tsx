// An OPn page's sections: one operator row of the Full mode panel (the plugin's OperatorRow) split
// in three, each control labelled (a page has no column headings), the strips in the operator's
// colour:
//  - OSCILLATOR: On / Off, Wave Form, the frequency box with Ratio / Fixed, Fixed Range, Coarse,
//    Fine and Detune (in portrait in two parts: `wave` and `tune`);
//  - LEVEL: Output, Velocity Sens and Level Scaling;
//  - ENVELOPE: the EG graph with its five knobs, EG Shift and Rate Scaling.
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { alpha } from '@mui/material/styles';
import type { ReactNode } from 'react';
import type { ParamRef } from '../../synth80/editor/model';
import { ControlLabel, Fader, Section, Selector, usePanelStyle } from '../../synth80/editor/panel';
import { OP, type OpParam, opId, type PanelOp } from '../params';
import { EgGraph } from './EgGraph';
import {
  DETUNE_LABELS,
  DETUNE_ORDER,
  EG_SHIFT_LABELS,
  EG_SHIFT_ORDER,
  FIXED_LABELS,
  OP_COLORS,
} from './labels';
import { FreqReadout, OpEnableSwitch, OpWaveformPicker } from './parts';
import { EgKnob, FixedRangeFader } from './sections';
import { useOperatorSolo } from './solo';

const opp = (op: PanelOp, name: OpParam): ParamRef => ({ id: opId(op, name) });

/** The faders' readout line under the rail: a column without one keeps the same bottom. */
const READOUT_H = 16;

/** A labelled column for a control that has no label of its own (as a fader's). */
function Column({
  label,
  children,
  minWidth,
}: {
  label: string;
  children: ReactNode;
  minWidth?: number;
}) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth }}>
      <ControlLabel>{label}</ControlLabel>
      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 1,
        }}
      >
        {children}
      </Box>
      <Box sx={{ height: READOUT_H, flexShrink: 0 }} aria-hidden />
    </Box>
  );
}

/** SOLO: this operator alone (the others off); again: all on. Lit while it is soloed. */
function SoloButton({ op }: { op: PanelOp }) {
  const { locked } = usePanelStyle();
  const { soloed, toggle, disabled } = useOperatorSolo(op);
  const color = OP_COLORS[op];
  return (
    <ButtonBase
      disableRipple
      aria-pressed={soloed}
      aria-label={soloed ? `OP${op} solo: all operators on` : `OP${op} solo`}
      disabled={locked || disabled}
      onClick={toggle}
      sx={{
        width: 44,
        height: 24,
        borderRadius: '8px',
        border: `1px solid ${soloed ? color : alpha(color, 0.45)}`,
        bgcolor: soloed ? color : 'transparent',
        color: soloed ? '#141414' : alpha(color, 0.9),
        fontSize: 10,
        fontWeight: 700,
        letterSpacing: '0.08em',
        '&.Mui-disabled': { opacity: 0.4 },
      }}
    >
      SOLO
    </ButtonBase>
  );
}

export function OpOscSection({
  op,
  part = 'all',
}: {
  op: PanelOp;
  part?: 'all' | 'wave' | 'tune';
}) {
  const wave = part !== 'tune';
  const tune = part !== 'wave';
  return (
    <Section
      title={part === 'tune' ? `OP${op} TUNE` : `OP${op} OSCILLATOR`}
      strip={OP_COLORS[op]}
      spread
    >
      {wave && (
        <Column label={'On /\nOff'} minWidth={44}>
          <Box sx={{ width: 44 }}>
            <OpEnableSwitch op={op} buttonHeight={24} />
          </Box>
          <SoloButton op={op} />
        </Column>
      )}
      {wave && (
        <Column label={'Wave\nForm'}>
          <OpWaveformPicker op={op} />
        </Column>
      )}
      {wave && (
        <Column label={'Freq\n'} minWidth={64}>
          <FreqReadout op={op} />
          <Selector
            p={opp(op, OP.FIXED_FREQUENCY)}
            options={FIXED_LABELS}
            hideLabel
            centerVertically
            width={50}
          />
        </Column>
      )}
      {tune && <FixedRangeFader op={op} labelled />}
      {tune && <Fader p={opp(op, OP.FREQUENCY)} label="Coarse" scale="none" />}
      {tune && <Fader p={opp(op, OP.FREQUENCY_FINE)} label="Fine" scale="none" />}
      {tune && (
        <Selector
          p={opp(op, OP.DETUNE)}
          label="Detune"
          options={DETUNE_LABELS}
          valueOrder={DETUNE_ORDER}
          rows={DETUNE_LABELS.length + 0.5}
          rowFloor={14}
        />
      )}
    </Section>
  );
}

export function OpLevelSection({ op }: { op: PanelOp }) {
  return (
    <Section title={`OP${op} LEVEL`} strip={OP_COLORS[op]} spread>
      <Fader p={opp(op, OP.OUTPUT_LEVEL)} label="Output" scale="none" />
      <Fader p={opp(op, OP.KEY_VELOCITY_SENSITIVITY)} label={'Velocity\nSens'} scale="none" />
      <Fader p={opp(op, OP.LEVEL_SCALING)} label={'Level\nScaling'} scale="none" />
    </Section>
  );
}

export function OpEgSection({ op }: { op: PanelOp }) {
  return (
    // Room on the right for the last fader's readout (wider than its rail).
    <Section title={`OP${op} ENVELOPE`} strip={OP_COLORS[op]} spread sx={{ pr: 1.5 }}>
      <Box
        sx={{ display: 'flex', flexDirection: 'column', flex: '1 1 0', minWidth: 200, gap: 0.5 }}
      >
        <Box sx={{ flex: '1 1 0', minHeight: 40, mt: 0.5 }}>
          <EgGraph op={op} />
        </Box>
        <Box sx={{ display: 'flex', justifyContent: 'space-around', flexShrink: 0 }}>
          <EgKnob op={op} name={OP.ATTACK_RATE} label="AR" size={32} />
          <EgKnob op={op} name={OP.DECAY1_RATE} label="D1R" size={32} />
          <EgKnob op={op} name={OP.DECAY1_LEVEL} label="D1L" size={32} />
          <EgKnob op={op} name={OP.DECAY2_RATE} label="D2R" size={32} />
          <EgKnob op={op} name={OP.RELEASE_RATE} label="RR" size={32} />
        </Box>
      </Box>
      {/* OP1's EG SHIFT is fixed to Off on the hardware (the plugin greys it out). */}
      <Box
        sx={{
          display: 'flex',
          opacity: op === 1 ? 0.35 : 1,
          pointerEvents: op === 1 ? 'none' : 'auto',
        }}
      >
        <Selector
          p={opp(op, OP.EG_SHIFT)}
          label={'EG\nShift'}
          options={EG_SHIFT_LABELS}
          valueOrder={EG_SHIFT_ORDER}
          rows={EG_SHIFT_LABELS.length + 0.5}
          rowFloor={14}
          width={48}
        />
      </Box>
      <Fader p={opp(op, OP.RATE_SCALING)} label={'Rate\nScaling'} scale="none" />
    </Section>
  );
}
