// MOD page: LFO-1, VCO MOD and PWM. Portrait: LFO-1 beside VCO MOD, PWM under them. Landscape: the
// three in one row, as in the plugin.
import type { ToneSlot } from '../params';
import { type PageArrangement, type PageItem, PageLayout, ToneScope } from './PageLayout';
import { Lfo1Section, PwmSection, VcoModSection } from './sections';

const LFO1: PageItem = { key: 'lfo1', node: <Lfo1Section page />, fr: 1.6, minW: 150 };
const VCO_MOD: PageItem = { key: 'vco-mod', node: <VcoModSection page />, fr: 1, minW: 95 };
const PWM: PageItem = { key: 'pwm', node: <PwmSection page />, fr: 2, minW: 200 };

export const MOD_PORTRAIT: PageArrangement = {
  minRowH: 210,
  rows: [{ items: [LFO1, VCO_MOD] }, { items: [PWM] }],
};

export const MOD_LANDSCAPE: PageArrangement = {
  minRowH: 210,
  rows: [{ items: [LFO1, VCO_MOD, PWM] }],
};

export function ModPage({ slot }: { slot: ToneSlot }) {
  return (
    <ToneScope slot={slot}>
      <PageLayout portrait={MOD_PORTRAIT} landscape={MOD_LANDSCAPE} />
    </ToneScope>
  );
}
