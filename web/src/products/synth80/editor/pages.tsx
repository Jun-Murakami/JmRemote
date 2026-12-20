// The editor's pages after MOD (ModPage.tsx): VCO, VCF, VCA, EFFECT and GLOBAL. Each lays out a few
// of the plugin's sections for portrait and for landscape (see PageLayout); EFFECT is the Synth-80
// FX faceplate, which already has its phone layouts.
import Box from '@mui/material/Box';
import { useActiveInstance } from '../../../core';
import { lcdPanelSx } from '../../synth80fx/lcd';
import { FxPanel } from '../../synth80fx/Synth80FxView';
import { GLOBAL, type ToneSlot } from '../params';
import { OVERSAMPLING_LABELS, POLYPHONY_LABELS } from './labels';
import { EffectLock, LcdSegments } from './lcdParts';
import {
  type PageArrangement,
  type PageItem,
  PageLayout,
  PatchScope,
  ToneScope,
} from './PageLayout';
import {
  AssignModeSection,
  BalanceSection,
  DynamicsSection,
  EnvSection,
  GlideSection,
  HpfSection,
  KeyFollowSection,
  KeyModeSection,
  MasterSection,
  MixerSection,
  ModAfterTouchSection,
  OctShiftSection,
  PitchBendSection,
  SyncSection,
  VcaSection,
  VcfSection,
  Vco1Section,
  Vco2Section,
} from './sections';

const item = (key: string, node: React.ReactNode, fr: number, minW: number): PageItem => ({
  key,
  node,
  fr,
  minW,
});

// ---- VCO: KEY FOLLOW, VCO-1, VCO-2, MIXER and SYNC ----------------------------------------------

const KEY_FOLLOW = item('key-follow', <KeyFollowSection page />, 1.2, 100);
const VCO1 = item('vco-1', <Vco1Section page />, 2.3, 290);
const SYNC = item('sync', <SyncSection />, 0.7, 70);
const VCO2 = item('vco-2', <Vco2Section page />, 1.8, 230);
const MIXER = item('mixer', <MixerSection page />, 0.8, 80);

/** Portrait: KEY FOLLOW, SYNC and MIXER on top, then VCO-1, then VCO-2. */
export const VCO_PORTRAIT: PageArrangement = {
  minRowH: 180,
  rows: [{ items: [KEY_FOLLOW, SYNC, MIXER] }, { items: [VCO1] }, { items: [VCO2] }],
};

/** Landscape: one row as the plugin, SYNC between VCO-1 and VCO-2. */
export const VCO_LANDSCAPE: PageArrangement = {
  minRowH: 200,
  rows: [{ items: [KEY_FOLLOW, VCO1, SYNC, VCO2, MIXER] }],
};

/** Tablet in landscape: KEY FOLLOW, SYNC and MIXER on top, VCO-1 beside VCO-2 below. */
export const VCO_TABLET: PageArrangement = {
  minRowH: 180,
  rows: [{ items: [KEY_FOLLOW, SYNC, MIXER] }, { items: [VCO1, VCO2] }],
};

export function VcoPage({ slot }: { slot: ToneSlot }) {
  return (
    <ToneScope slot={slot}>
      <PageLayout portrait={VCO_PORTRAIT} landscape={VCO_LANDSCAPE} tablet={VCO_TABLET} />
    </ToneScope>
  );
}

// ---- VCF: HPF and VCF ---------------------------------------------------------------------------

/** Portrait: HPF beside VCF, whose seven controls go on two lines. */
export const VCF_PORTRAIT: PageArrangement = {
  minRowH: 340,
  rows: [
    {
      items: [
        item('hpf', <HpfSection page />, 0.6, 62),
        item('vcf', <VcfSection page twoLines />, 2, 190),
      ],
    },
  ],
};

/** Landscape: one row as the plugin. */
export const VCF_LANDSCAPE: PageArrangement = {
  minRowH: 210,
  rows: [
    {
      items: [item('hpf', <HpfSection page />, 0.7, 62), item('vcf', <VcfSection page />, 4, 290)],
    },
  ],
};

export function VcfPage({ slot }: { slot: ToneSlot }) {
  return (
    <ToneScope slot={slot}>
      <PageLayout portrait={VCF_PORTRAIT} landscape={VCF_LANDSCAPE} />
    </ToneScope>
  );
}

// ---- VCA: VCA, DYNAMICS, ENV-1 and ENV-2 --------------------------------------------------------

const VCA = item('vca', <VcaSection page />, 0.8, 85);
const DYNAMICS = item('dynamics', <DynamicsSection page />, 1.2, 135);
const ENV1 = item('env-1', <EnvSection env={1} page />, 2.5, 240);
const ENV2 = item('env-2', <EnvSection env={2} page />, 2.5, 240);

/** Portrait: VCA beside DYNAMICS, then ENV-1, then ENV-2. */
export const VCA_PORTRAIT: PageArrangement = {
  minRowH: 180,
  rows: [{ items: [VCA, DYNAMICS] }, { items: [ENV1] }, { items: [ENV2] }],
};

/** Landscape: one row as the plugin. */
export const VCA_LANDSCAPE: PageArrangement = {
  minRowH: 210,
  rows: [{ items: [VCA, DYNAMICS, ENV1, ENV2] }],
};

/** Tablet in landscape: VCA beside DYNAMICS on top, ENV-1 beside ENV-2 below. */
export const VCA_TABLET: PageArrangement = {
  minRowH: 180,
  rows: [{ items: [VCA, DYNAMICS] }, { items: [ENV1, ENV2] }],
};

export function VcaPage({ slot }: { slot: ToneSlot }) {
  return (
    <ToneScope slot={slot}>
      <PageLayout portrait={VCA_PORTRAIT} landscape={VCA_LANDSCAPE} tablet={VCA_TABLET} />
    </ToneScope>
  );
}

// ---- EFFECT: the effect rack, PATCH VOLUME and VOLUME --------------------------------------------

/** The Synth-80 FX faceplate, with the synth's EFFECT LOCK beside EFFECT CHAIN. */
export function EffectPage() {
  const { missing } = useActiveInstance();
  return (
    <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <FxPanel chainExtra={<EffectLock disabled={missing} />} />
    </Box>
  );
}

// ---- GLOBAL: MASTER .. MOD & AFTER TOUCH, OVERSAMPLING, POLYPHONY --------------------------------

/** OVERSAMPLING and POLYPHONY on a piece of LCD, as in the plugin's bottom row. */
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
      <LcdSegments id={GLOBAL.OVERSAMPLING} title="OVERSAMPLING" options={OVERSAMPLING_LABELS} />
      <LcdSegments id={GLOBAL.POLYPHONY} title="POLYPHONY" options={POLYPHONY_LABELS} />
    </Box>
  );
}

const MASTER = item('master', <MasterSection page />, 1.5, 150);
const KEY_MODE = item('key-mode', <KeyModeSection page />, 1.1, 110);
const BALANCE = item('balance', <BalanceSection page />, 1, 105);
const OCT_SHIFT = item('oct-shift', <OctShiftSection page />, 0.7, 62);
const ASSIGN = item('assign', <AssignModeSection page />, 1.6, 170);
const GLIDE = item('glide', <GlideSection page />, 0.6, 55);
const PITCH_BEND = item('pitch-bend', <PitchBendSection page />, 1.5, 160);
const MOD_AT = item('mod-at', <ModAfterTouchSection page />, 1.5, 160);
const SETTINGS = item('settings', <SettingsLcd />, 1.7, 290);
const SETTINGS_STACKED = item('settings', <SettingsLcd stacked />, 1.2, 190);

/** Portrait: two or three sections a row; the LCD settings beside MOD & AFTER TOUCH. */
export const GLOBAL_PORTRAIT: PageArrangement = {
  minRowH: 150,
  rows: [
    { items: [MASTER, KEY_MODE] },
    { items: [BALANCE, OCT_SHIFT, GLIDE] },
    { items: [ASSIGN, PITCH_BEND] },
    { items: [MOD_AT, SETTINGS_STACKED] },
  ],
};

/** Landscape: the plugin's patch row on two rows, the LCD settings at the end of the second. */
export const GLOBAL_LANDSCAPE: PageArrangement = {
  minRowH: 150,
  rows: [
    { items: [MASTER, KEY_MODE, BALANCE, OCT_SHIFT, ASSIGN] },
    { items: [GLIDE, PITCH_BEND, MOD_AT, SETTINGS] },
  ],
};

export function GlobalPage({ slot }: { slot: ToneSlot }) {
  return (
    <PatchScope slot={slot}>
      <PageLayout portrait={GLOBAL_PORTRAIT} landscape={GLOBAL_LANDSCAPE} />
    </PatchScope>
  );
}
