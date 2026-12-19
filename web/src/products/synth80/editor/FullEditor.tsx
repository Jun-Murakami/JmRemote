// Full mode: the plugin's panel nearly as it is, scrolled over with a finger. The rows and their
// column proportions are those of the plugin window (Synth-80 webui ToneEditorRows and App.tsx's
// patch row), at the window's full size; a phone shows part of it and scrolls both ways, a tablet
// in landscape shows the whole width.
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { type ReactNode, useEffect, useState } from 'react';
import { type ParamControl, useActiveInstance, useParam } from '../../../core';
import { EffectChain } from '../../synth80fx/EffectChain';
import {
  LCD_FILL,
  LCD_INK,
  LCD_INK_LIGHT,
  lcdPanelSx,
  metalFaceplateSx,
} from '../../synth80fx/lcd';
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
import {
  EnvelopePanel,
  Lfo1RateFader,
  Lfo2RateKnob,
  Muted,
  VcoRange,
  VcoSyncOverlay,
} from './compound';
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
  OVERSAMPLING_LABELS,
  POLARITY_LABELS,
  POLYPHONY_LABELS,
  PWM_SOURCE_LABELS,
  STEREO_MODE_LABELS,
  VCF_ENV_LABELS,
  VCO_KEY_FOLLOW_LABELS,
  VCO1_WAVES,
  VCO2_WAVES,
} from './labels';
import {
  KEY_MODE_WHOLE,
  keyModeIndex,
  ToneSlotContext,
  useKeyModeParam,
  useSectionParam,
  useToneParam,
  useToneSlot,
} from './model';
import {
  Fader,
  Knob,
  LOWER_STRIP,
  PATCH_STRIP,
  PanelStyleContext,
  polarityOption,
  Section,
  Selector,
  UPPER_STRIP,
  waveOption,
} from './panel';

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
        <Section title="LFO-1">
          <Lfo1RateFader />
          <Fader control={useToneParam('LFO1_DELAY')} label="DELAY" scale="right" />
          <Selector
            control={useToneParam('LFO1_WAVE')}
            label={'WAVE\nFORM'}
            options={LFO_WAVES}
            rows={EDITOR_SELECTOR_ROWS}
            render={waveOption}
          />
        </Section>
        <Section title="VCO MOD">
          <Fader control={useToneParam('VCO_MOD_LFO_AMOUNT')} label="LFO-1" scale="left" />
          <Fader control={useToneParam('VCO_MOD_ENV1_AMOUNT')} label="ENV-1" scale="right" />
        </Section>
        <Section title="PWM">
          <Fader control={useToneParam('PULSE_WIDTH')} label="PW" scale="left" />
          <Fader control={useToneParam('PWM_AMOUNT')} label="PWM" scale="right" />
          <Selector
            control={useToneParam('PWM_SOURCE')}
            label="SOURCE"
            options={PWM_SOURCE_LABELS}
            rows={EDITOR_SELECTOR_ROWS}
          />
          <Selector
            control={useToneParam('PWM_POLARITY')}
            label="POL"
            options={POLARITY_LABELS}
            rows={EDITOR_SELECTOR_ROWS}
            render={polarityOption}
          />
        </Section>
        <Box
          sx={{
            position: 'relative',
            display: 'grid',
            gridTemplateColumns: '1fr 2.25fr 1.75fr 0.7fr',
            height: '100%',
            minHeight: 0,
          }}
        >
          <Section title="KEY FOLLOW">
            <Fader control={useToneParam('VCO_KEY_FOLLOW')} label="KYBD" scale="both" />
            <Selector
              control={useToneParam('VCO_KEY_FOLLOW_SEL')}
              label={'VCO\nSEL'}
              options={VCO_KEY_FOLLOW_LABELS}
              rows={EDITOR_SELECTOR_ROWS}
            />
          </Section>
          <Section title="VCO-1" joinLeft sx={{ pr: '35px' }}>
            <Fader control={useToneParam('XMOD_MANUAL')} label={'XMOD\nMAN'} scale="left" />
            <Fader control={useToneParam('XMOD_ENV1_AMOUNT')} label={'XMOD\nENV'} scale="right" />
            <Selector
              control={useToneParam('XMOD_POLARITY')}
              label={'XMOD\nPOL'}
              options={POLARITY_LABELS}
              rows={EDITOR_SELECTOR_ROWS}
              render={polarityOption}
            />
            <Selector
              control={useToneParam('VCO1_MOD_MODE')}
              label="MOD"
              options={MOD_MODE_LABELS}
              rows={EDITOR_SELECTOR_ROWS}
              render={polarityOption}
            />
            <VcoRange vco2={false} />
            <Selector
              control={useToneParam('VCO1_WAVE')}
              label={'WAVE\nFORM'}
              options={VCO1_WAVES}
              rows={EDITOR_SELECTOR_ROWS}
              render={waveOption}
            />
          </Section>
          <Section title="VCO-2" joinLeft sx={{ pl: '35px' }}>
            <Selector
              control={useToneParam('VCO2_MOD_MODE')}
              label="MOD"
              options={MOD_MODE_LABELS}
              rows={EDITOR_SELECTOR_ROWS}
              render={polarityOption}
            />
            <VcoRange vco2 />
            <Knob control={useToneParam('VCO2_FINE_TUNE')} label="TUNE" size={49} bipolar />
            <Selector
              control={useToneParam('VCO2_WAVE')}
              label={'WAVE\nFORM'}
              options={VCO2_WAVES}
              rows={EDITOR_SELECTOR_ROWS}
              render={waveOption}
            />
          </Section>
          <Section title="MIXER" joinLeft>
            <Knob control={useToneParam('VCO_MIX')} label="MIX 1/2" size={49} bipolar />
          </Section>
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
        <Section title="HPF">
          <Fader control={useToneParam('HPF_CUTOFF')} label="FREQ" scale="both" />
        </Section>
        <Section title="VCF">
          <Fader control={useToneParam('VCF_CUTOFF')} label="FREQ" scale="left" />
          <Fader control={useToneParam('VCF_RESONANCE')} label="RES" scale="right" />
          <Selector
            control={useToneParam('VCF_ENV_SELECT')}
            label="ENV"
            options={VCF_ENV_LABELS}
            rows={EDITOR_SELECTOR_ROWS}
          />
          <Selector
            control={useToneParam('VCF_ENV_POLARITY')}
            label="POL"
            options={POLARITY_LABELS}
            rows={EDITOR_SELECTOR_ROWS}
            render={polarityOption}
          />
          <Fader control={useToneParam('VCF_ENV_AMOUNT')} label="ENV" scale="left" />
          <Fader control={useToneParam('VCF_LFO_AMOUNT')} label="LFO-1" scale="none" />
          <Fader control={useToneParam('VCF_KEY_FOLLOW')} label={'KEY\nFOLLOW'} scale="right" />
        </Section>
        <Section title="VCA">
          <Fader control={useToneParam('VCA_LEVEL')} label={'ENV-2\nLEVEL'} scale="left" />
          <Fader control={useToneParam('VCA_LFO_AMOUNT')} label="LFO-1" scale="right" />
        </Section>
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: '1.0fr 2.5fr 2.5fr',
            height: '100%',
            minHeight: 0,
          }}
        >
          <Section title="DYNAMICS">
            <Fader control={useToneParam('DYNAMICS_TIME')} label="TIME" scale="left" />
            <Fader control={useToneParam('DYNAMICS_LEVEL')} label="LEVEL" scale="right" />
            <Selector
              control={useToneParam('EG_RESET')}
              label={'ENV\nRESET'}
              options={ON_OFF_LABELS}
              rows={EDITOR_SELECTOR_ROWS}
            />
          </Section>
          <Section title="ENV-1" joinLeft>
            <EnvelopePanel env={1} />
          </Section>
          <Section title="ENV-2" joinLeft>
            <EnvelopePanel env={2} />
          </Section>
        </Box>
      </Box>
    </>
  );
}

// ---- patch row ----------------------------------------------------------------------------------

/** MASTER / KEY MODE / BALANCE: shared by both tones. */
function GlobalPatchSections() {
  const keyMode = useKeyModeParam();
  const mode = keyModeIndex(keyMode.param?.value);
  return (
    <>
      <Section title="MASTER">
        <Knob control={useParam(GLOBAL.MASTER_TUNE)} label="TUNE" bipolar />
        <Knob control={useParam(GLOBAL.MASTER_DYN_SENS)} label={'DYN\nSENS'} />
        <Selector
          control={useParam(GLOBAL.STEREO_MODE)}
          label="STEREO"
          options={STEREO_MODE_LABELS}
        />
      </Section>
      <Section title="KEY MODE">
        <Selector
          control={keyMode}
          label="MODE"
          options={KEY_MODE_DISPLAY_LABELS}
          valueOrder={KEY_MODE_VALUE_ORDER}
        />
        <Muted off={mode !== 2}>
          <Knob control={useParam(GLOBAL.SPLIT_POINT)} label={'SPLIT\nPOINT'} />
        </Muted>
      </Section>
      <Section title="BALANCE">
        <Muted off={mode === KEY_MODE_WHOLE}>
          <Knob control={useParam(GLOBAL.BALANCE)} label="UPPER / LOWER" bipolar invert />
        </Muted>
      </Section>
    </>
  );
}

/** OCT SHIFT .. MOD & AFTER TOUCH: one set per tone (the tone being edited). */
function PerSectionPatchSections() {
  const assign = useSectionParam('ASSIGN_MODE');
  const assignIdx = Math.round((assign.param?.value ?? 0) * 4);
  const lfo2Mode = useSectionParam('LFO2_MODE');
  return (
    <>
      <Section title="OCT SHIFT">
        <Selector
          control={useSectionParam('OCTAVE_SHIFT')}
          label="SHIFT"
          options={OCTAVE_SHIFT_LABELS}
          itemHeight={14}
        />
      </Section>
      <Section title="ASSIGN MODE">
        <Selector control={assign} label="ASSIGN" options={ASSIGN_MODE_LABELS} itemHeight={14} />
        <Muted off={assignIdx === 0 || assignIdx === 3}>
          <Knob control={useSectionParam('UNISON_DETUNE')} label={'UNISON\nDETUNE'} />
        </Muted>
        <Selector
          control={useSectionParam('HOLD_MODE')}
          label="HOLD"
          options={HOLD_MODE_LABELS}
          centerVertically
        />
      </Section>
      <Section title="GLIDE">
        <Knob control={useSectionParam('PORTAMENTO_TIME')} label="TIME" />
      </Section>
      <Section title="PITCH BEND">
        <Knob control={useSectionParam('BEND_RANGE')} label="SENS" />
        <Selector
          control={useSectionParam('VCO1_BEND_MODE')}
          label="VCO-1"
          options={BEND_MODE_LABELS}
        />
        <Selector
          control={useSectionParam('VCO2_BEND_MODE')}
          label="VCO-2"
          options={BEND_MODE_LABELS}
        />
      </Section>
      <Section title="MOD & AFTER TOUCH">
        <Knob control={useSectionParam('AFTERTOUCH_SENS')} label="SENS" />
        <Selector control={lfo2Mode} label="SELECT" options={LFO2_MODE_LABELS} />
        <Muted off={(lfo2Mode.param?.value ?? 0) >= 0.5}>
          <Lfo2RateKnob />
        </Muted>
      </Section>
    </>
  );
}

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
        <GlobalPatchSections />
        <PerSectionPatchSections />
      </Box>
    </PanelStyleContext.Provider>
  );
}

// ---- LCD row ------------------------------------------------------------------------------------

/** A row of LCD buttons for one enum parameter (OVERSAMPLING / POLYPHONY). */
function LcdSegments({
  control,
  title,
  options,
}: {
  control: ParamControl;
  title: string;
  options: readonly string[];
}) {
  const { missing } = useActiveInstance();
  const n = options.length;
  const current = Math.round((control.param?.value ?? 0) * (n - 1));
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 0.5 }}>
      <Box sx={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', color: LCD_INK }}>
        {title}
      </Box>
      <Box sx={{ display: 'flex' }} role="radiogroup" aria-label={title}>
        {options.map((opt, i) => {
          const on = i === current;
          return (
            <ButtonBase
              key={opt}
              role="radio"
              aria-checked={on}
              disabled={missing || control.param === undefined}
              onClick={() => control.commit(n > 1 ? i / (n - 1) : 0)}
              sx={{
                minWidth: 34,
                height: 26,
                px: 0.5,
                fontSize: 11,
                fontWeight: on ? 700 : 500,
                color: on ? LCD_INK_LIGHT : LCD_INK,
                bgcolor: on ? LCD_FILL : 'transparent',
                border: `1px solid ${LCD_INK}`,
                ml: i === 0 ? 0 : '-1px',
                borderRadius: i === 0 ? '4px 0 0 4px' : i === n - 1 ? '0 4px 4px 0' : 0,
              }}
            >
              {opt}
            </ButtonBase>
          );
        })}
      </Box>
    </Box>
  );
}

function LockIcon({ open }: { open: boolean }) {
  return (
    <svg width={12} height={12} viewBox="0 0 24 24" aria-hidden="true" style={{ display: 'block' }}>
      <path
        fill="currentColor"
        d={
          open
            ? 'M12 17c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2m6-9h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6h1.9c0-1.71 1.39-3.1 3.1-3.1s3.1 1.39 3.1 3.1v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2m0 12H6V10h12z'
            : 'M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2m-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2m3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1s3.1 1.39 3.1 3.1z'
        }
      />
    </svg>
  );
}

/** EFFECT LOCK: keeps the effect chain when another patch is loaded. */
function EffectLock({ disabled }: { disabled: boolean }) {
  const lock = useParam(GLOBAL.EFFECT_LOCK);
  const on = isOn(lock);
  return (
    <ButtonBase
      aria-pressed={on}
      disabled={disabled || lock.param === undefined}
      onClick={() => lock.commit(on ? 0 : 1)}
      sx={{
        height: 26,
        px: 1,
        gap: 0.5,
        borderRadius: '4px',
        border: `1px solid ${LCD_INK}`,
        fontSize: 10,
        fontWeight: 700,
        letterSpacing: '0.06em',
        color: on ? LCD_INK_LIGHT : LCD_INK,
        bgcolor: on ? LCD_FILL : 'transparent',
      }}
    >
      <LockIcon open={!on} />
      EFFECT LOCK
    </ButtonBase>
  );
}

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
            control={useParam(GLOBAL.OVERSAMPLING)}
            title="OVERSAMPLING"
            options={OVERSAMPLING_LABELS}
          />
          <LcdSegments
            control={useParam(GLOBAL.POLYPHONY)}
            title="POLYPHONY"
            options={POLYPHONY_LABELS}
          />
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
        ...metalFaceplateSx,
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
            p: 2,
            display: 'flex',
            flexDirection: 'column',
            gap: GAP,
            color: '#e0e0e0',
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
