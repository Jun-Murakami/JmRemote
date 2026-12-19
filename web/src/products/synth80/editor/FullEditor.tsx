// Full mode: the plugin's panel nearly as it is, scrolled over with a finger. The rows and their
// column proportions are those of the plugin window (Synth-80 webui ToneEditorRows and App.tsx's
// patch row), at the window's full size; a phone shows part of it and scrolls both ways, a tablet
// in landscape shows the whole width.
import Box from '@mui/material/Box';
import { type ReactNode, useEffect, useState } from 'react';
import { useActiveInstance, useParam } from '../../../core';
import { EffectChain } from '../../synth80fx/EffectChain';
import { lcdPanelSx, metalFaceplateSx, prepareBrushedNoise } from '../../synth80fx/lcd';
import { findType } from '../../synth80fx/meta';
import {
  ChainBypass,
  isOn,
  LCD_DIVIDER,
  MasterVolume,
  PatchVolume,
  useFxRack,
} from '../../synth80fx/rack';
import { SlotEditor } from '../../synth80fx/SlotEditor';
import { GLOBAL, type ToneSlot } from '../params';
import { VcoSyncOverlay } from './compound';
import { OVERSAMPLING_LABELS, POLYPHONY_LABELS } from './labels';
import { EffectLock, LcdSegments } from './lcdParts';
import { KEY_MODE_WHOLE, keyModeIndex, ToneSlotContext, useToneSlot } from './model';
import { LOWER_STRIP, PATCH_STRIP, PanelStyleContext, UPPER_STRIP } from './panel';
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
const LCD_ROW_H = 230;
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

function useWidth(): [(el: HTMLElement | null) => void, number] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);
  // One justified effect: observes the element's width (external system).
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      setWidth(Math.floor(entries[0]?.contentRect.width ?? 0));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, width];
}

function LcdRow() {
  const { missing } = useActiveInstance();
  const { types, slots, chain, selected, setSelected, toggleBypass, selectType, move } =
    useFxRack();
  const [measure, editorWidth] = useWidth();
  const sel = slots[selected];
  return (
    <Box sx={{ display: 'flex', gap: 2, alignItems: 'stretch', minHeight: LCD_ROW_H }}>
      <Box sx={{ flex: 1, minWidth: 0, display: 'flex', gap: 1.5, p: 1, ...lcdPanelSx }}>
        <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
          <Box sx={{ display: 'flex', alignItems: 'center' }}>
            <ChainBypass disabled={missing} />
          </Box>
          <EffectChain
            slots={chain}
            types={types}
            selected={selected}
            disabled={missing}
            onSelect={setSelected}
            onToggleBypass={toggleBypass}
            onSelectType={selectType}
            onMove={move}
          />
          <Box sx={{ height: '1px', bgcolor: LCD_DIVIDER, mx: -1 }} />
          <Box ref={measure} sx={{ flex: 1, minWidth: 0 }}>
            {sel && (
              <SlotEditor
                slot={selected}
                type={findType(types, chain[selected].typeId)}
                bypassed={isOn(sel.bypass)}
                params={sel.params}
                width={editorWidth}
                disabled={missing}
              />
            )}
          </Box>
        </Box>
        <Box
          sx={{
            flexShrink: 0,
            width: 128,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 2,
            borderLeft: `1px dashed ${LCD_DIVIDER}`,
            pl: 1,
          }}
        >
          <EffectLock disabled={missing} />
          <PatchVolume disabled={missing} />
        </Box>
        <Box
          sx={{
            flexShrink: 0,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            gap: 2,
            borderLeft: `1px dashed ${LCD_DIVIDER}`,
            pl: 1.5,
            pr: 0.5,
          }}
        >
          <LcdSegments
            id={GLOBAL.OVERSAMPLING}
            title="OVERSAMPLING"
            options={OVERSAMPLING_LABELS}
          />
          <LcdSegments id={GLOBAL.POLYPHONY} title="POLYPHONY" options={POLYPHONY_LABELS} />
        </Box>
      </Box>
      <Box sx={{ flexShrink: 0 }}>
        <MasterVolume disabled={missing} height={150} />
      </Box>
    </Box>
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

/**
 * A screen at least this wide (wider than any phone in landscape) shrinks the panel to its width
 * instead of scrolling sideways: a 10-inch-class tablet sees the whole panel at about 85 to 95 %.
 * Narrower screens (phones, tablets in portrait) keep the full size and scroll.
 */
export const FIT_MIN_W = Math.round(PANEL_MIN_W * 0.8);

/** The panel's scale for a scroll box `width` px wide (1 = full size). */
export function panelScale(width: number): number {
  return width >= FIT_MIN_W && width < PANEL_MIN_W ? width / PANEL_MIN_W : 1;
}

/** The element's layout height (the border box, which a CSS transform does not change). */
function useLayoutHeight(): [(el: HTMLElement | null) => void, number] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [height, setHeight] = useState(0);
  // One justified effect: observes the element's size (external system).
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const box = entries[0]?.borderBoxSize?.[0];
      setHeight(Math.ceil(box ? box.blockSize : el.offsetHeight));
    });
    ro.observe(el, { box: 'border-box' });
    return () => ro.disconnect();
  }, [el]);
  return [setEl, height];
}

export function FullEditor({ slot }: { slot: ToneSlot }) {
  // One justified effect: the faceplate's noise bitmap is drawn once (a canvas, outside React).
  useEffect(prepareBrushedNoise, []);
  const [measureBox, boxWidth] = useWidth();
  const [measurePanel, panelHeight] = useLayoutHeight();
  const scale = panelScale(boxWidth);
  const scaled = scale < 1;
  return (
    <Box
      ref={measureBox}
      sx={{
        // Scrolls both ways on a phone; pinch-zoom stays with the page.
        flex: 1,
        minHeight: 0,
        overflow: 'auto',
        overscrollBehavior: 'contain',
        borderRadius: 1,
        // The faceplate is painted on the panel itself, so it scrolls with the controls (the
        // browser moves the panel as one layer instead of repainting a fixed background).
        bgcolor: '#0b0b0b',
      }}
    >
      {/* Scaled: this box takes the panel's on-screen size, so the scroll area matches it. */}
      <Box
        sx={
          scaled
            ? { width: PANEL_MIN_W * scale, height: panelHeight * scale, overflow: 'hidden' }
            : undefined
        }
      >
        <Box
          ref={measurePanel}
          sx={{
            minWidth: PANEL_MIN_W,
            ...(scaled && {
              width: PANEL_MIN_W,
              transform: `scale(${scale})`,
              transformOrigin: '0 0',
            }),
            ...(!scaled && { minHeight: '100%' }),
            p: 2,
            display: 'flex',
            flexDirection: 'column',
            gap: GAP,
            color: '#e0e0e0',
            ...metalFaceplateSx,
          }}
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
        </Box>
      </Box>
    </Box>
  );
}
