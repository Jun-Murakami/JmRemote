// Full mode: the plugin's panel nearly as it is, scrolled over with a finger. The rows and their
// column proportions are those of the plugin window (Synth-80 webui ToneEditorRows and App.tsx's
// patch row), at the window's full size; a phone shows part of it and scrolls both ways, a tablet
// in landscape shows the whole width.
import Box from '@mui/material/Box';
import type { ReactNode } from 'react';
import { useActiveInstance, useParam } from '../../../core';
import { GLOBAL, type ToneSlot } from '../params';
import { VcoSyncOverlay } from './compound';
import { EffectLcdRow } from './EffectLcdRow';
import { OVERSAMPLING_LABELS, POLYPHONY_LABELS } from './labels';
import { LcdSegments } from './lcdParts';
import { KEY_MODE_WHOLE, keyModeIndex, ToneSlotContext, useToneSlot } from './model';
import { LOWER_STRIP, PATCH_STRIP, PanelStyleContext, UPPER_STRIP } from './panel';
import { fitScale, ScaledPanel, TABLET_FIT_MIN_W } from './ScaledPanel';
import {
  AssignModeSection,
  BalanceSection,
  DynamicsSection,
  EnvSection,
  GlideSection,
  HpfSection,
  KeyFollowSection,
  KeyModeSection,
  Lfo1Section,
  MasterSection,
  MixerSection,
  ModAfterTouchSection,
  OctShiftSection,
  PitchBendSection,
  PwmSection,
  VcaSection,
  VcfSection,
  Vco1Section,
  Vco2Section,
  VcoModSection,
} from './sections';

/**
 * The panel's design width: the plugin window at full size (its controls are drawn at that size,
 * and no section is narrower than what it holds). Wider screens stretch it; a tablet shrinks it to
 * fit (FIT_MIN_W); phones scroll.
 */
export const PANEL_MIN_W = 1240;
const TONE_ROW_H = 236;
const PATCH_ROW_H = 150;
const GAP = 0.75;

// ---- tone rows ----------------------------------------------------------------------------------

function ToneRows() {
  const slot = useToneSlot();
  const strip = slot === 'lower' ? LOWER_STRIP : UPPER_STRIP;
  return (
    <>
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: '1fr 0.8fr 1.35fr 6.25fr',
          gap: 0.6,
          height: TONE_ROW_H,
        }}
      >
        <Lfo1Section />
        <VcoModSection />
        <PwmSection />
        <Box
          sx={{
            position: 'relative',
            display: 'grid',
            gridTemplateColumns: '1fr 2.25fr 1.75fr 0.7fr',
            height: '100%',
            minHeight: 0,
          }}
        >
          <KeyFollowSection />
          <Vco1Section />
          <Vco2Section />
          <MixerSection />
          <VcoSyncOverlay stripColor={strip} />
        </Box>
      </Box>
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: 'minmax(72px, 0.72fr) 2.6fr 1.0fr 6.0fr',
          gap: 0.6,
          height: TONE_ROW_H,
        }}
      >
        <HpfSection />
        <VcfSection />
        <VcaSection />
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: '1.0fr 2.5fr 2.5fr',
            height: '100%',
            minHeight: 0,
          }}
        >
          <DynamicsSection />
          <EnvSection env={1} />
          <EnvSection env={2} />
        </Box>
      </Box>
    </>
  );
}

// ---- patch row ----------------------------------------------------------------------------------

function PatchRow() {
  return (
    <PanelStyleContext.Provider
      value={{ accent: PATCH_STRIP, locked: useActiveInstance().missing }}
    >
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: '1.7fr 1.0fr 0.9fr 1.0fr 1.55fr 0.95fr 1.4fr 1.5fr',
          gap: 0.6,
          height: PATCH_ROW_H,
        }}
      >
        <MasterSection />
        <KeyModeSection />
        <BalanceSection />
        <OctShiftSection />
        <AssignModeSection />
        <GlideSection />
        <PitchBendSection />
        <ModAfterTouchSection />
      </Box>
    </PanelStyleContext.Provider>
  );
}

// ---- LCD row ------------------------------------------------------------------------------------

function LcdRow() {
  return (
    <EffectLcdRow
      settings={
        <>
          <LcdSegments
            id={GLOBAL.OVERSAMPLING}
            title="OVERSAMPLING"
            options={OVERSAMPLING_LABELS}
          />
          <LcdSegments id={GLOBAL.POLYPHONY} title="POLYPHONY" options={POLYPHONY_LABELS} />
        </>
      }
    />
  );
}

// ---- the panel ----------------------------------------------------------------------------------

function TonePanel({ slot, children }: { slot: ToneSlot; children: ReactNode }) {
  const { missing } = useActiveInstance();
  const lowerSilent = keyModeIndex(useParam(GLOBAL.KEY_MODE).param?.value) === KEY_MODE_WHOLE;
  return (
    <ToneSlotContext.Provider value={slot}>
      <PanelStyleContext.Provider
        value={{ accent: slot === 'lower' ? LOWER_STRIP : UPPER_STRIP, locked: missing }}
      >
        {/* Whole mode: Lower does not sound, so its tone dims (as the plugin's). */}
        <Box
          sx={{
            display: 'flex',
            flexDirection: 'column',
            gap: GAP,
            opacity: slot === 'lower' && lowerSilent ? 0.4 : 1,
            transition: 'opacity 200ms ease',
          }}
        >
          {children}
        </Box>
      </PanelStyleContext.Provider>
    </ToneSlotContext.Provider>
  );
}

/** Tablets from TABLET_FIT_MIN_W shrink the panel to their width (about 80 % at the narrowest). */
export const FIT_MIN_W = TABLET_FIT_MIN_W;

/** The panel's scale for a scroll box `width` px wide (1 = full size). */
export function panelScale(width: number): number {
  return fitScale(width, PANEL_MIN_W, FIT_MIN_W);
}

export function FullEditor({ slot }: { slot: ToneSlot }) {
  return (
    <ScaledPanel
      designWidth={PANEL_MIN_W}
      fitMinWidth={FIT_MIN_W}
      sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: GAP }}
    >
      <TonePanel slot={slot}>
        <ToneRows />
      </TonePanel>
      {/* The patch row does not dim with Lower in Whole mode (its values stay in step). */}
      <ToneSlotContext.Provider value={slot}>
        <PatchRow />
      </ToneSlotContext.Provider>
      <Box sx={{ mt: 1 }}>
        <LcdRow />
      </Box>
    </ScaledPanel>
  );
}
