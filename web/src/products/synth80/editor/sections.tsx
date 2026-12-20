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
import { useEffect, useRef, useState } from 'react';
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
import { PAGE_GAP } from './PageLayout';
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

/** VCF's first part: cutoff, resonance, and the envelope's source and polarity. The two switches
 *  say ENV in their labels: the ENV fader below (the amount) is a different thing. */
function VcfFirstLine({ page }: SectionProps) {
  return (
    <>
      <Fader p={{ tone: 'VCF_CUTOFF' }} label="FREQ" scale="left" />
      <Fader p={{ tone: 'VCF_RESONANCE' }} label="RES" scale="right" />
      <Selector
        p={{ tone: 'VCF_ENV_SELECT' }}
        label={'ENV\nSOURCE'}
        options={VCF_ENV_LABELS}
        rows={selectorRows(page, VCF_ENV_LABELS.length)}
      />
      <Selector
        p={{ tone: 'VCF_ENV_POLARITY' }}
        label={'ENV\nPOL'}
        options={POLARITY_LABELS}
        rows={selectorRows(page, POLARITY_LABELS.length)}
        render={polarityOption}
      />
    </>
  );
}

/** VCF's amounts: envelope, LFO-1 and key follow. */
function VcfSecondLine() {
  return (
    <>
      <Fader p={{ tone: 'VCF_ENV_AMOUNT' }} label="ENV" scale="left" />
      <Fader p={{ tone: 'VCF_LFO_AMOUNT' }} label="LFO-1" scale="none" />
      <Fader p={{ tone: 'VCF_KEY_FOLLOW' }} label={'KEY\nFOLLOW'} scale="right" />
    </>
  );
}

/** VCF in one row (Full mode and pages in landscape). */
export function VcfSection({ page }: SectionProps) {
  return (
    <Section title="VCF" spread={page}>
      <VcfFirstLine page={page} />
      <VcfSecondLine />
    </Section>
  );
}

/** Height (plugin px) a section's title strip takes above its controls (Section's padding top). */
const SECTION_TITLE_H = 22;
/** Space (plugin px) above VCF's second line, where it has no title of its own. */
const SECOND_LINE_TOP = 8;
/** Section's padding below its controls (pb 0.6). */
const SECTION_PAD_BOTTOM = 4.8;
const SECTION_BORDER = '1px solid rgba(255,255,255,0.1)';

/**
 * A page in portrait: HPF and VCF as a reverse L. HPF sits top-left beside VCF's first line, as
 * tall as it (same fader length); VCF's amounts run along the whole bottom, under HPF too. The
 * top line is taller by the title strip, so every fader on the page has the same length.
 */
export function HpfVcfPortrait() {
  const hpfRef = useRef<HTMLDivElement | null>(null);
  const [hpfW, setHpfW] = useState(0);
  // One justified effect: measures HPF's width (external system), where the L's inner border runs.
  useEffect(() => {
    const el = hpfRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.borderBoxSize?.[0]?.inlineSize ?? el.offsetWidth;
      setHpfW((prev) => (prev === w ? prev : w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Each line's fader length is its height less what sits around the faders: the top line loses
  // the title strip, the gap under HPF and the section's padding below; the bottom one its top
  // space, padding and border. A flex item's padding and border count in its base size, so the
  // bottom box starts at those; the top line's basis is set so both get the same fader length.
  const topExtra = SECTION_TITLE_H + PAGE_GAP + SECTION_PAD_BOTTOM + 1;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <Box sx={{ display: 'flex', gap: `${PAGE_GAP}px`, flex: `1 1 ${topExtra}px`, minHeight: 0 }}>
        <Box ref={hpfRef} sx={{ flex: '0.6 1 0', minWidth: 62, pb: `${PAGE_GAP}px` }}>
          <HpfSection page />
        </Box>
        <Box sx={{ flex: '2 1 0', minWidth: 0 }}>
          <Section
            title="VCF"
            spread
            sx={{ borderBottomWidth: 0, pb: `${PAGE_GAP + SECTION_PAD_BOTTOM}px` }}
          >
            <VcfFirstLine page />
          </Section>
        </Box>
      </Box>
      <Box
        sx={{
          position: 'relative',
          flex: '1 1 0',
          minHeight: 0,
          border: SECTION_BORDER,
          borderTopWidth: 0,
          px: 0.75,
          pt: `${SECOND_LINE_TOP}px`,
          pb: `${SECTION_PAD_BOTTOM}px`,
          display: 'flex',
          alignItems: 'stretch',
          justifyContent: 'space-evenly',
          gap: 0.4,
        }}
      >
        {/* The L's inner border: under HPF, up to where VCF's first line begins. */}
        <Box
          aria-hidden="true"
          sx={{ position: 'absolute', top: 0, left: '-1px', borderTop: SECTION_BORDER }}
          style={{ width: hpfW + PAGE_GAP + 1 }}
        />
        <VcfSecondLine />
      </Box>
    </Box>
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
