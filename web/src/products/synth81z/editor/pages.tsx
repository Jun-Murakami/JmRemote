// Synth81Z's pages besides ALG (see AlgPage): a few of the panel's sections laid out for the screen
// and drawn larger (Synth-80's PageLayout: an arrangement for portrait and one for landscape, in
// the plugin's px, scaled up to the screen; nothing scrolls).
//  - LFO: the LFO section (in portrait in two: wave .. delay with Amp Enable, then the depths);
//  - OP1..OP4: one operator in three sections (OSCILLATOR, LEVEL, ENVELOPE);
//  - GLOBAL: MOD WHEEL, PORTAMENT, FUNCTION (with the hardware parameters), MASTER TUNE and
//    POLYPHONY on a piece of LCD;
//  - EFFECT: the effect rack (Synth-80 FX's faceplate), PATCH VOLUME, EFFECT LOCK and VOLUME.
//
// PERFORMANCE mode: the voice's pages say why there is nothing to edit (the plugin shows its
// mixer); GLOBAL keeps MASTER TUNE and POLYPHONY, EFFECT stays as it is.
import Box from '@mui/material/Box';
import type { ReactNode } from 'react';
import { useActiveInstance } from '../../../core';
import { EffectLock, LcdSegments } from '../../synth80/editor/lcdParts';
import {
  type PageArrangement,
  type PageArrangements,
  type PageItem,
  PageLayout,
} from '../../synth80/editor/PageLayout';
import { lcdPanelSx } from '../../synth80fx/lcd';
import { FxPanel } from '../../synth80fx/Synth80FxView';
import { GLOBAL, type PanelOp } from '../params';
import { SYNTH81Z_MASTER } from './FullEditor';
import { POLYPHONY_LABELS } from './labels';
import { MasterTune } from './MasterTune';
import { OpEgSection, OpLevelSection, OpOscSection } from './opSections';
import {
  FunctionSection,
  LfoSection,
  ModWheelSection,
  OperatorPanel,
  PortamentoSection,
  VoicePanel,
} from './sections';

const item = (key: string, node: ReactNode, fr: number, minW: number): PageItem => ({
  key,
  node,
  fr,
  minW,
});

// ---- LFO -------------------------------------------------------------------------------------------

const LFO = item('lfo', <LfoSection page />, 1, 400);
const LFO_WAVE = item('lfo-wave', <LfoSection page part="wave" />, 1, 200);
const LFO_DEPTH = item('lfo-depth', <LfoSection page part="depth" />, 1, 160);

/** Portrait: the wave, speed, delay and Amp Enable, then the depths and sensitivities. */
export const LFO_PORTRAIT: PageArrangement = {
  minRowH: 200,
  rows: [{ items: [LFO_WAVE] }, { items: [LFO_DEPTH] }],
};

/** Landscape: one row as the plugin. */
export const LFO_LANDSCAPE: PageArrangement = { minRowH: 210, rows: [{ items: [LFO] }] };

export function LfoPage() {
  return (
    <VoicePanel>
      <PageLayout portrait={LFO_PORTRAIT} landscape={LFO_LANDSCAPE} />
    </VoicePanel>
  );
}

// ---- OP1..OP4 --------------------------------------------------------------------------------------

/** The tallest of an operator's sections at its smallest (OSCILLATOR: On / Off with SOLO). */
const OP_ROW_MIN_H = 192;

/**
 * One operator's arrangements: portrait in three rows; a phone in landscape in one row (it has
 * little height); a tablet in landscape in two.
 */
export function opArrangements(op: PanelOp): PageArrangements {
  const osc = item(`op${op}-osc`, <OpOscSection op={op} />, 2.4, 440);
  const wave = item(`op${op}-wave`, <OpOscSection op={op} part="wave" />, 1, 250);
  const tune = item(`op${op}-tune`, <OpOscSection op={op} part="tune" />, 1.1, 200);
  const level = item(`op${op}-level`, <OpLevelSection op={op} />, 0.9, 140);
  const eg = item(`op${op}-eg`, <OpEgSection op={op} />, 1.6, 330);
  return {
    portrait: {
      minRowH: OP_ROW_MIN_H,
      rows: [{ items: [wave] }, { items: [tune, level] }, { items: [eg] }],
    },
    landscape: { minRowH: OP_ROW_MIN_H, rows: [{ items: [osc, level, eg] }] },
    tablet: { minRowH: OP_ROW_MIN_H, rows: [{ items: [osc, level] }, { items: [eg] }] },
  };
}

const OP_ARRANGEMENTS = {
  1: opArrangements(1),
  2: opArrangements(2),
  3: opArrangements(3),
  4: opArrangements(4),
} as const;

export function OpPage({ op }: { op: PanelOp }) {
  return (
    <OperatorPanel>
      {/* A page per operator: its own key, so switching OP1 → OP2 starts the page afresh. */}
      <PageLayout key={op} {...OP_ARRANGEMENTS[op]} />
    </OperatorPanel>
  );
}

// ---- GLOBAL ----------------------------------------------------------------------------------------

/** MASTER TUNE and POLYPHONY on a piece of LCD, as in the plugin's bottom row. */
function SettingsLcd({ stacked = false }: { stacked?: boolean }) {
  return (
    <Box
      sx={{
        height: '100%',
        display: 'flex',
        flexDirection: stacked ? 'column' : 'row',
        alignItems: 'center',
        justifyContent: 'space-evenly',
        gap: 1.5,
        p: 1,
        boxSizing: 'border-box',
        ...lcdPanelSx,
      }}
    >
      <MasterTune />
      <LcdSegments id={GLOBAL.POLYPHONY} title="POLYPHONY" options={POLYPHONY_LABELS} />
    </Box>
  );
}

const MOD_WHEEL = item('mod-wheel', <ModWheelSection page />, 0.8, 104);
const PORTAMENT = item('portament', <PortamentoSection page />, 1.1, 130);
const FUNCTION = item('function', <FunctionSection page />, 1.4, 160);
const SETTINGS = item('settings', <SettingsLcd />, 1.6, 330);
const SETTINGS_STACKED = item('settings', <SettingsLcd stacked />, 1.1, 175);

/** Portrait: MOD WHEEL beside PORTAMENT, then FUNCTION beside the LCD settings. */
export const GLOBAL_PORTRAIT: PageArrangement = {
  minRowH: 200,
  rows: [{ items: [MOD_WHEEL, PORTAMENT] }, { items: [FUNCTION, SETTINGS_STACKED] }],
};

/** Landscape: one row. */
export const GLOBAL_LANDSCAPE: PageArrangement = {
  minRowH: 210,
  rows: [{ items: [MOD_WHEEL, PORTAMENT, FUNCTION, SETTINGS_STACKED] }],
};

/** PERFORMANCE: only the settings shared by both modes. */
const GLOBAL_SHARED: PageArrangement = { minRowH: 120, rows: [{ items: [SETTINGS] }] };

export function GlobalPage({ performance }: { performance: boolean }) {
  return (
    <VoicePanel>
      {performance ? (
        <Box sx={{ flex: '0 0 auto', height: 180, display: 'flex' }}>
          <PageLayout portrait={GLOBAL_SHARED} landscape={GLOBAL_SHARED} maxScale={1.5} />
        </Box>
      ) : (
        <PageLayout portrait={GLOBAL_PORTRAIT} landscape={GLOBAL_LANDSCAPE} />
      )}
    </VoicePanel>
  );
}

// ---- EFFECT ----------------------------------------------------------------------------------------

/** Synth-80 FX's faceplate with EFFECT LOCK beside EFFECT CHAIN and Synth81Z's VOLUME range. */
export function EffectPage() {
  const { missing } = useActiveInstance();
  return (
    <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <FxPanel chainExtra={<EffectLock disabled={missing} />} masterRange={SYNTH81Z_MASTER} />
    </Box>
  );
}
