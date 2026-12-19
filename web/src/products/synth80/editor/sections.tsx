// The panel's sections as parts of their own, shared by Full mode (the plugin's layout) and the
// pages (the same sections laid out for a phone or a tablet). A section reads the tone being edited
// from ToneSlotContext and the colours from PanelStyleContext, like the rest of the panel.
//
// `page`: on a page a section is wider than in the plugin window: its controls spread over the
// width, and a selector's buttons are larger (a bigger share of the column, or taller rows).
// In Full mode the sections of a block share borders (joinLeft) and VCO-1 / VCO-2 leave room for
// the SYNC switch laid over their divider; on a page each section stands alone and SYNC has a
// section of its own.
import Box from '@mui/material/Box';
import { GLOBAL } from '../params';
import { EnvelopePanel, Lfo1RateFader, Lfo2RateKnob, Muted, VcoRange } from './compound';
import {
  ASSIGN_MODE_LABELS,
  BEND_MODE_LABELS,
  EDITOR_SELECTOR_ROWS,
  HOLD_MODE_LABELS,
  KEY_MODE_DISPLAY_LABELS,
  KEY_MODE_VALUE_ORDER,
  LFO_WAVES,
  LFO2_MODE_LABELS,
  MOD_MODE_LABELS,
  OCTAVE_SHIFT_LABELS,
  ON_OFF_LABELS,
  POLARITY_LABELS,
  PWM_SOURCE_LABELS,
  STEREO_MODE_LABELS,
  SYNC_LABELS,
  VCF_ENV_LABELS,
  VCO_KEY_FOLLOW_LABELS,
  VCO1_WAVES,
  VCO2_WAVES,
} from './labels';
import { KEY_MODE_WHOLE, keyModeIndex, useKeyModeParam, useSectionParam } from './model';
import { Fader, Knob, polarityOption, Section, Selector, waveOption } from './panel';

export interface SectionProps {
  page?: boolean;
}

/** Rows a selector is laid out for: the plugin's 7 in Full mode; at most 5 on a page. */
export const selectorRows = (page: boolean | undefined, options: number) =>
  page ? Math.max(options, 5) : EDITOR_SELECTOR_ROWS;

/** A patch-row selector's button height: the plugin's in Full mode, taller on a page. */
const patchItemH = (page: boolean | undefined, full?: number) => (page ? 20 : full);

// ---- tone: MOD ----------------------------------------------------------------------------------

export function Lfo1Section({ page }: SectionProps) {
  return (
    <Section title="LFO-1" spread={page}>
      <Lfo1RateFader />
      <Fader p={{ tone: 'LFO1_DELAY' }} label="DELAY" scale="right" />
      <Selector
        p={{ tone: 'LFO1_WAVE' }}
        label={'WAVE\nFORM'}
        options={LFO_WAVES}
        rows={selectorRows(page, LFO_WAVES.length)}
        render={waveOption}
      />
    </Section>
  );
}

export function VcoModSection({ page }: SectionProps) {
  return (
    <Section title="VCO MOD" spread={page}>
      <Fader p={{ tone: 'VCO_MOD_LFO_AMOUNT' }} label="LFO-1" scale="left" />
      <Fader p={{ tone: 'VCO_MOD_ENV1_AMOUNT' }} label="ENV-1" scale="right" />
    </Section>
  );
}

export function PwmSection({ page }: SectionProps) {
  return (
    <Section title="PWM" spread={page}>
      <Fader p={{ tone: 'PULSE_WIDTH' }} label="PW" scale="left" />
      <Fader p={{ tone: 'PWM_AMOUNT' }} label="PWM" scale="right" />
      <Selector
        p={{ tone: 'PWM_SOURCE' }}
        label="SOURCE"
        options={PWM_SOURCE_LABELS}
        rows={selectorRows(page, PWM_SOURCE_LABELS.length)}
      />
      <Selector
        p={{ tone: 'PWM_POLARITY' }}
        label="POL"
        options={POLARITY_LABELS}
        rows={selectorRows(page, POLARITY_LABELS.length)}
        render={polarityOption}
      />
    </Section>
  );
}

// ---- tone: VCO ----------------------------------------------------------------------------------

export function KeyFollowSection({ page }: SectionProps) {
  return (
    <Section title="KEY FOLLOW" spread={page}>
      <Fader p={{ tone: 'VCO_KEY_FOLLOW' }} label="KYBD" scale="both" />
      <Selector
        p={{ tone: 'VCO_KEY_FOLLOW_SEL' }}
        label={'VCO\nSEL'}
        options={VCO_KEY_FOLLOW_LABELS}
        rows={selectorRows(page, VCO_KEY_FOLLOW_LABELS.length)}
      />
    </Section>
  );
}

/** Room left beside the VCO-1 / VCO-2 divider for Full mode's SYNC switch. */
const SYNC_ROOM = '35px';

export function Vco1Section({ page }: SectionProps) {
  return (
    <Section title="VCO-1" spread={page} joinLeft={!page} sx={page ? undefined : { pr: SYNC_ROOM }}>
      <Fader p={{ tone: 'XMOD_MANUAL' }} label={'XMOD\nMAN'} scale="left" />
      <Fader p={{ tone: 'XMOD_ENV1_AMOUNT' }} label={'XMOD\nENV'} scale="right" />
      <Selector
        p={{ tone: 'XMOD_POLARITY' }}
        label={'XMOD\nPOL'}
        options={POLARITY_LABELS}
        rows={selectorRows(page, POLARITY_LABELS.length)}
        render={polarityOption}
      />
      <Selector
        p={{ tone: 'VCO1_MOD_MODE' }}
        label="MOD"
        options={MOD_MODE_LABELS}
        rows={selectorRows(page, MOD_MODE_LABELS.length)}
        render={polarityOption}
      />
      <VcoRange vco2={false} />
      <Selector
        p={{ tone: 'VCO1_WAVE' }}
        label={'WAVE\nFORM'}
        options={VCO1_WAVES}
        rows={selectorRows(page, VCO1_WAVES.length)}
        render={waveOption}
      />
    </Section>
  );
}

export function Vco2Section({ page }: SectionProps) {
  return (
    <Section title="VCO-2" spread={page} joinLeft={!page} sx={page ? undefined : { pl: SYNC_ROOM }}>
      <Selector
        p={{ tone: 'VCO2_MOD_MODE' }}
        label="MOD"
        options={MOD_MODE_LABELS}
        rows={selectorRows(page, MOD_MODE_LABELS.length)}
        render={polarityOption}
      />
      <VcoRange vco2 />
      <Knob p={{ tone: 'VCO2_FINE_TUNE' }} label="TUNE" size={49} bipolar />
      <Selector
        p={{ tone: 'VCO2_WAVE' }}
        label={'WAVE\nFORM'}
        options={VCO2_WAVES}
        rows={selectorRows(page, VCO2_WAVES.length)}
        render={waveOption}
      />
    </Section>
  );
}

export function MixerSection({ page }: SectionProps) {
  return (
    <Section title="MIXER" spread={page} joinLeft={!page}>
      <Knob p={{ tone: 'VCO_MIX' }} label="MIX 1/2" size={49} bipolar />
    </Section>
  );
}

/** A page's SYNC (Full mode lays the switch over the VCO-1 / VCO-2 divider instead). */
export function SyncSection() {
  return (
    <Section title="SYNC" spread>
      <Selector
        p={{ tone: 'VCO_SYNC' }}
        label={'1 ⇄ 2'}
        options={SYNC_LABELS}
        rows={selectorRows(true, SYNC_LABELS.length)}
      />
    </Section>
  );
}

// ---- tone: VCF ----------------------------------------------------------------------------------

export function HpfSection({ page }: SectionProps) {
  return (
    <Section title="HPF" spread={page}>
      <Fader p={{ tone: 'HPF_CUTOFF' }} label="FREQ" scale="both" />
    </Section>
  );
}

/**
 * VCF. `twoLines` (a page in portrait): the cutoff, resonance and the envelope's choice on the
 * first line, the three amounts on the second, so the section fits a phone's width.
 */
export function VcfSection({ page, twoLines = false }: SectionProps & { twoLines?: boolean }) {
  const first = (
    <>
      <Fader p={{ tone: 'VCF_CUTOFF' }} label="FREQ" scale="left" />
      <Fader p={{ tone: 'VCF_RESONANCE' }} label="RES" scale="right" />
      <Selector
        p={{ tone: 'VCF_ENV_SELECT' }}
        label="ENV"
        options={VCF_ENV_LABELS}
        rows={selectorRows(page, VCF_ENV_LABELS.length)}
      />
      <Selector
        p={{ tone: 'VCF_ENV_POLARITY' }}
        label="POL"
        options={POLARITY_LABELS}
        rows={selectorRows(page, POLARITY_LABELS.length)}
        render={polarityOption}
      />
    </>
  );
  const second = (
    <>
      <Fader p={{ tone: 'VCF_ENV_AMOUNT' }} label="ENV" scale="left" />
      <Fader p={{ tone: 'VCF_LFO_AMOUNT' }} label="LFO-1" scale="none" />
      <Fader p={{ tone: 'VCF_KEY_FOLLOW' }} label={'KEY\nFOLLOW'} scale="right" />
    </>
  );
  if (!twoLines) {
    return (
      <Section title="VCF" spread={page}>
        {first}
        {second}
      </Section>
    );
  }
  const line = {
    flex: 1,
    minHeight: 0,
    display: 'flex',
    alignItems: 'stretch',
    justifyContent: 'space-evenly',
  } as const;
  return (
    <Section title="VCF" spread>
      <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Box sx={line}>{first}</Box>
        <Box sx={line}>{second}</Box>
      </Box>
    </Section>
  );
}

// ---- tone: VCA ----------------------------------------------------------------------------------

export function VcaSection({ page }: SectionProps) {
  return (
    <Section title="VCA" spread={page}>
      <Fader p={{ tone: 'VCA_LEVEL' }} label={'ENV-2\nLEVEL'} scale="left" />
      <Fader p={{ tone: 'VCA_LFO_AMOUNT' }} label="LFO-1" scale="right" />
    </Section>
  );
}

export function DynamicsSection({ page }: SectionProps) {
  return (
    <Section title="DYNAMICS" spread={page}>
      <Fader p={{ tone: 'DYNAMICS_TIME' }} label="TIME" scale="left" />
      <Fader p={{ tone: 'DYNAMICS_LEVEL' }} label="LEVEL" scale="right" />
      <Selector
        p={{ tone: 'EG_RESET' }}
        label={'ENV\nRESET'}
        options={ON_OFF_LABELS}
        rows={selectorRows(page, ON_OFF_LABELS.length)}
      />
    </Section>
  );
}

export function EnvSection({ env, page }: SectionProps & { env: 1 | 2 }) {
  return (
    <Section title={env === 1 ? 'ENV-1' : 'ENV-2'} joinLeft={!page}>
      <EnvelopePanel env={env} page={page} />
    </Section>
  );
}

// ---- patch: shared by both tones ----------------------------------------------------------------

export function MasterSection({ page }: SectionProps) {
  return (
    <Section title="MASTER" spread={page}>
      <Knob p={{ id: GLOBAL.MASTER_TUNE }} label="TUNE" bipolar />
      <Knob p={{ id: GLOBAL.MASTER_DYN_SENS }} label={'DYN\nSENS'} />
      <Selector
        p={{ id: GLOBAL.STEREO_MODE }}
        label="STEREO"
        options={STEREO_MODE_LABELS}
        itemHeight={patchItemH(page)}
      />
    </Section>
  );
}

export function KeyModeSection({ page }: SectionProps) {
  const keyMode = useKeyModeParam();
  const mode = keyModeIndex(keyMode.param?.value);
  return (
    <Section title="KEY MODE" spread={page}>
      <Selector
        control={keyMode}
        label="MODE"
        options={KEY_MODE_DISPLAY_LABELS}
        valueOrder={KEY_MODE_VALUE_ORDER}
        itemHeight={patchItemH(page)}
      />
      <Muted off={mode !== 2}>
        <Knob p={{ id: GLOBAL.SPLIT_POINT }} label={'SPLIT\nPOINT'} />
      </Muted>
    </Section>
  );
}

export function BalanceSection({ page }: SectionProps) {
  const mode = keyModeIndex(useKeyModeParam().param?.value);
  return (
    <Section title="BALANCE" spread={page}>
      <Muted off={mode === KEY_MODE_WHOLE}>
        <Knob p={{ id: GLOBAL.BALANCE }} label="UPPER / LOWER" bipolar invert />
      </Muted>
    </Section>
  );
}

// ---- patch: per section (the tone being edited) -------------------------------------------------

export function OctShiftSection({ page }: SectionProps) {
  return (
    <Section title="OCT SHIFT" spread={page}>
      <Selector
        p={{ section: 'OCTAVE_SHIFT' }}
        label="SHIFT"
        options={OCTAVE_SHIFT_LABELS}
        itemHeight={patchItemH(page, 14)}
      />
    </Section>
  );
}

export function AssignModeSection({ page }: SectionProps) {
  const assign = useSectionParam('ASSIGN_MODE');
  const assignIdx = Math.round((assign.param?.value ?? 0) * 4);
  return (
    <Section title="ASSIGN MODE" spread={page}>
      <Selector
        control={assign}
        label="ASSIGN"
        options={ASSIGN_MODE_LABELS}
        itemHeight={patchItemH(page, 14)}
      />
      <Muted off={assignIdx === 0 || assignIdx === 3}>
        <Knob p={{ section: 'UNISON_DETUNE' }} label={'UNISON\nDETUNE'} />
      </Muted>
      <Selector
        p={{ section: 'HOLD_MODE' }}
        label="HOLD"
        options={HOLD_MODE_LABELS}
        itemHeight={patchItemH(page)}
        centerVertically
      />
    </Section>
  );
}

export function GlideSection({ page }: SectionProps) {
  return (
    <Section title="GLIDE" spread={page}>
      <Knob p={{ section: 'PORTAMENTO_TIME' }} label="TIME" />
    </Section>
  );
}

export function PitchBendSection({ page }: SectionProps) {
  return (
    <Section title="PITCH BEND" spread={page}>
      <Knob p={{ section: 'BEND_RANGE' }} label="SENS" />
      <Selector
        p={{ section: 'VCO1_BEND_MODE' }}
        label="VCO-1"
        options={BEND_MODE_LABELS}
        itemHeight={patchItemH(page)}
      />
      <Selector
        p={{ section: 'VCO2_BEND_MODE' }}
        label="VCO-2"
        options={BEND_MODE_LABELS}
        itemHeight={patchItemH(page)}
      />
    </Section>
  );
}

export function ModAfterTouchSection({ page }: SectionProps) {
  const lfo2Mode = useSectionParam('LFO2_MODE');
  return (
    <Section title="MOD & AFTER TOUCH" spread={page}>
      <Knob p={{ section: 'AFTERTOUCH_SENS' }} label="SENS" />
      <Selector
        control={lfo2Mode}
        label="SELECT"
        options={LFO2_MODE_LABELS}
        itemHeight={patchItemH(page)}
      />
      <Muted off={(lfo2Mode.param?.value ?? 0) >= 0.5}>
        <Lfo2RateKnob />
      </Muted>
    </Section>
  );
}
