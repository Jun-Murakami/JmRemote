// The panel's sections as parts of their own, shared by Full mode (the plugin's layout) and the
// pages (the same sections laid out for a phone or a tablet). A section reads the tone being edited
// from ToneSlotContext and the colours from PanelStyleContext, like the rest of the panel.
//
// `page`: on a page a section is wider than in the plugin window: its controls spread over the
// width, and a selector's buttons take a larger share of the column's height (bigger targets).

import { Lfo1RateFader } from './compound';
import { EDITOR_SELECTOR_ROWS, LFO_WAVES, POLARITY_LABELS, PWM_SOURCE_LABELS } from './labels';
import { Fader, polarityOption, Section, Selector, waveOption } from './panel';

export interface SectionProps {
  page?: boolean;
}

/** Rows a selector is laid out for: the plugin's 7 in Full mode; at most 5 on a page. */
export const selectorRows = (page: boolean | undefined, options: number) =>
  page ? Math.max(options, 5) : EDITOR_SELECTOR_ROWS;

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
