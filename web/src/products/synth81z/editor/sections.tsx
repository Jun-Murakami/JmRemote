// Synth81Z's panel sections, as its plugin window lays them out (Synth81Z webui
// components/tx81z/VoiceColumn.tsx, AlgorithmSection.tsx, OperatorRow.tsx, OperatorRows.tsx and
// HardwareParamsPopover.tsx): the voice column (ALGORITHM / LFO / MOD WHEEL, PORTAMENT, FUNCTION)
// and the four operator rows with their column headings. Faders, knobs and selectors are
// Synth-80's panel parts; the colours come from PanelStyleContext (red in the voice column, white
// in the operator rows) as the plugin's themes.
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Dialog from '@mui/material/Dialog';
import { alpha } from '@mui/material/styles';
import { type ReactNode, useMemo, useState } from 'react';
import { type ParamControl, useActiveInstance, useParam } from '../../../core';
import { monoFontFamily } from '../../../design';
import type { ParamRef } from '../../synth80/editor/model';
import {
  ControlLabel,
  Fader,
  Knob,
  PanelStyleContext,
  Section,
  Selector,
  WaveIcon,
} from '../../synth80/editor/panel';
import {
  OP,
  OP_RANGES,
  type OpParam,
  opId,
  PANEL_OPS,
  type PanelOp,
  rawOf,
  VOICE,
  type VoiceParam,
} from '../params';
import { AlgorithmDiagram, algorithmCanvasSize } from './AlgorithmDiagram';
import { AlgorithmPicker } from './AlgorithmPicker';
import { ALGORITHMS, algorithmIndex } from './algorithms';
import { EgGraph } from './EgGraph';
import { useElementSize } from './hooks';
import {
  DETUNE_LABELS,
  DETUNE_ORDER,
  EG_SHIFT_LABELS,
  EG_SHIFT_ORDER,
  FIXED_LABELS,
  FOOT_SWITCH_LABELS,
  FOOT_SWITCH_ORDER,
  LFO_WAVE_LABELS,
  ON_OFF_LABELS,
  ON_OFF_ORDER,
  OP_BACKGROUND_COLORS,
  OP_FRAME_ALPHA,
  OP_FRAME_COLORS,
  OP_SELECTOR_ROWS,
  OP_STRIP,
  POLY_MONO_LABELS,
  PORTA_MODE_LABELS,
  VOICE_STRIP,
} from './labels';
import {
  AmpEnableToggle,
  FreqReadout,
  OpNameBar,
  OpWaveformPicker,
  useOpFreqText,
  useOpParam,
} from './parts';

const vp = (name: VoiceParam): ParamRef => ({ id: VOICE[name] });
const opp = (op: PanelOp, name: OpParam): ParamRef => ({ id: opId(op, name) });

const TEXT = '#e0e0e0';
const TEXT_SOFT = '#a0a0a0';

/** The voice column's colours: the hardware's vermillion strips and controls. */
export function VoicePanel({ children }: { children: ReactNode }) {
  const { missing } = useActiveInstance();
  return (
    <PanelStyleContext.Provider
      value={{ accent: VOICE_STRIP, locked: missing, mixedCaseLabels: true }}
    >
      {children}
    </PanelStyleContext.Provider>
  );
}

/** The operator rows' colours: white controls (the plugin's OP_STRIP theme). */
export function OperatorPanel({ children }: { children: ReactNode }) {
  const { missing } = useActiveInstance();
  return (
    <PanelStyleContext.Provider
      value={{ accent: OP_STRIP, locked: missing, mixedCaseLabels: true }}
    >
      {children}
    </PanelStyleContext.Provider>
  );
}

/** A section that continues the one above it (shares its top border, as the plugin's). */
const JOIN_TOP = { borderTopWidth: 0 } as const;

// ---- selectors stacked in one column -------------------------------------------------------------

interface StackItem {
  p: ParamRef;
  label: string;
  options: readonly string[];
  valueOrder?: readonly number[];
  render?: (opt: string, index: number) => ReactNode;
}

/** Two selectors in one column (LFO Wave Form over Sync, Mono/Poly over Porta Mode). */
function SelectorStack({
  top,
  bottom,
  width,
}: {
  top: StackItem;
  bottom: StackItem;
  width: number;
}) {
  const item = (it: StackItem) => (
    <Box
      sx={{
        flex: `${it.options.length + 0.5} 1 0`,
        minHeight: 0,
        display: 'flex',
        justifyContent: 'center',
      }}
    >
      <Selector
        p={it.p}
        label={it.label}
        options={it.options}
        valueOrder={it.valueOrder}
        render={it.render}
        rows={it.options.length + 0.5}
        width={width}
      />
    </Box>
  );
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      {item(top)}
      {item(bottom)}
    </Box>
  );
}

const lfoWaveOption = (opt: string) => <WaveIcon wave={opt === 'S/Hold' ? 'Random' : opt} />;

// ---- ALGORITHM -------------------------------------------------------------------------------------

const DIAGRAM_BOX = 18;
/** The captions' on-screen size (the panel's readouts). */
const CAPTION_PX = 12;

/** Each operator's frequency as the diagram's captions ("1.00", "440Hz"). */
function useFreqCaptions(): Record<PanelOp, string> {
  return {
    1: useOpFreqText(1).replace(/\s+/g, ''),
    2: useOpFreqText(2).replace(/\s+/g, ''),
    3: useOpFreqText(3).replace(/\s+/g, ''),
    4: useOpFreqText(4).replace(/\s+/g, ''),
  };
}

export function AlgorithmSection() {
  const control = useParam(VOICE.ALGORITHM);
  const { missing } = useActiveInstance();
  const [pickerOpen, setPickerOpen] = useState(false);
  const index = algorithmIndex(control.param?.value ?? 0);
  const algorithm = ALGORITHMS[index];
  const captions = useFreqCaptions();
  const [measure, size] = useElementSize();
  const canvas = algorithmCanvasSize(DIAGRAM_BOX, true);
  const fit = Math.min((size.w - 8) / canvas.w, (size.h - 6) / canvas.h);
  const disabled = missing || control.param === undefined;
  return (
    <Section title="ALGORITHM" sx={{ px: 1.25, pb: 1.25, pt: 4.25 }}>
      <Box sx={{ display: 'flex', alignItems: 'stretch', gap: 1.25, flex: 1, minWidth: 0 }}>
        <ButtonBase
          disableRipple
          disabled={disabled}
          onClick={() => setPickerOpen(true)}
          aria-label={`Algorithm ${algorithm.label}: choose another`}
          sx={{
            flex: '1 1 auto',
            minWidth: 0,
            flexDirection: 'column',
            gap: 0.4,
            borderRadius: 1,
            border: `1px solid ${alpha(TEXT_SOFT, 0.25)}`,
          }}
        >
          <Box
            ref={measure}
            sx={{ flex: '1 1 auto', minHeight: 0, width: '100%', px: 0.5, py: 0.4 }}
          >
            <AlgorithmDiagram
              algorithm={algorithm}
              boxSize={DIAGRAM_BOX}
              captions={fit > 0.55 ? captions : undefined}
              captionFontSize={fit > 0 ? CAPTION_PX / fit : undefined}
            />
          </Box>
          <Box
            sx={{
              fontFamily: monoFontFamily,
              fontSize: 12,
              letterSpacing: '0.1em',
              color: TEXT,
              lineHeight: 1,
              pb: 0.5,
            }}
          >
            {algorithm.label}
          </Box>
        </ButtonBase>
        <Fader p={vp(VOICE.FEEDBACK)} label="Feedback" scale="none" />
      </Box>
      <AlgorithmPicker
        open={pickerOpen}
        value={index}
        onSelect={(i) => control.commit(i / (ALGORITHMS.length - 1))}
        onClose={() => setPickerOpen(false)}
      />
    </Section>
  );
}

// ---- LFO -------------------------------------------------------------------------------------------

function AmpEnableColumn() {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: 44 }}>
      <ControlLabel>{'Amp\nEnable'}</ControlLabel>
      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          gap: '3px',
        }}
      >
        {PANEL_OPS.map((op) => (
          <AmpEnableToggle key={op} op={op} />
        ))}
      </Box>
      <Box sx={{ height: 16, flexShrink: 0 }} aria-hidden />
    </Box>
  );
}

/**
 * LFO. On a page (`page`) it stands alone (no shared border); `part` splits it in two for a page in
 * portrait: the wave, speed, delay and Amp Enable, then the depths and sensitivities.
 */
export function LfoSection({
  page = false,
  part = 'all',
}: {
  page?: boolean;
  part?: 'all' | 'wave' | 'depth';
} = {}) {
  const wave = part !== 'depth';
  const depth = part !== 'wave';
  return (
    <Section
      title={part === 'depth' ? 'LFO DEPTH / SENS' : 'LFO'}
      spread
      sx={page ? undefined : JOIN_TOP}
    >
      {wave && (
        <SelectorStack
          width={40}
          top={{
            p: vp(VOICE.LFO_WAVE),
            label: 'Wave\nForm',
            options: LFO_WAVE_LABELS,
            render: lfoWaveOption,
          }}
          bottom={{
            p: vp(VOICE.LFO_SYNC),
            label: 'Sync',
            options: ON_OFF_LABELS,
            valueOrder: ON_OFF_ORDER,
          }}
        />
      )}
      {wave && <Fader p={vp(VOICE.LFO_SPEED)} label="Speed" scale="none" />}
      {wave && <Fader p={vp(VOICE.LFO_DELAY)} label="Delay" scale="none" />}
      {depth && <Fader p={vp(VOICE.LFO_PITCH_MOD_DEPTH)} label={'Pitch\nDepth'} scale="none" />}
      {depth && <Fader p={vp(VOICE.PITCH_MOD_SENSITIVITY)} label={'Pitch\nSens'} scale="none" />}
      {depth && <Fader p={vp(VOICE.LFO_AMP_MOD_DEPTH)} label={'Amp\nDepth'} scale="none" />}
      {depth && <Fader p={vp(VOICE.AMP_MOD_SENSITIVITY)} label={'Amp\nSens'} scale="none" />}
      {wave && <AmpEnableColumn />}
    </Section>
  );
}

// ---- MOD WHEEL / PORTAMENT / FUNCTION ------------------------------------------------------------

export function ModWheelSection({ page = false }: { page?: boolean } = {}) {
  return (
    <Section title="MOD WHEEL" spread sx={page ? undefined : JOIN_TOP}>
      <Fader p={vp(VOICE.MOD_WHEEL_PITCH)} label={'Pitch\nRange'} scale="none" />
      <Fader p={vp(VOICE.MOD_WHEEL_AMPLITUDE)} label={'Amp\nRange'} scale="none" />
    </Section>
  );
}

export function PortamentoSection({ page = false }: { page?: boolean } = {}) {
  return (
    <Section title="PORTAMENT" spread joinLeft={!page} sx={page ? undefined : JOIN_TOP}>
      <SelectorStack
        width={54}
        top={{ p: vp(VOICE.POLY_MONO), label: 'Mono/\nPoly', options: POLY_MONO_LABELS }}
        bottom={{ p: vp(VOICE.PORTAMENTO_MODE), label: 'Porta Mode', options: PORTA_MODE_LABELS }}
      />
      <Fader p={vp(VOICE.PORTAMENTO_TIME)} label={'Porta\nTime'} scale="none" />
    </Section>
  );
}

function HardwareParamsButton({ onOpen }: { onOpen: () => void }) {
  const { missing } = useActiveInstance();
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: 52 }}>
      <ControlLabel>{'Hardware\nParams'}</ControlLabel>
      <Box sx={{ flex: 1, minHeight: 0, display: 'flex', alignItems: 'center' }}>
        <ButtonBase
          onClick={onOpen}
          disabled={missing}
          aria-haspopup="dialog"
          aria-label="Open the hardware parameters"
          sx={{
            flexDirection: 'column',
            width: 52,
            height: 40,
            borderRadius: '3px',
            border: '1px solid rgba(255,255,255,0.3)',
            bgcolor: '#2a2a2a',
            boxShadow: 'inset 0 1px 0 rgba(255,255,255,0.08), 0 1px 2px rgba(0,0,0,0.5)',
            color: TEXT,
            fontSize: 10.5,
            fontWeight: 700,
            letterSpacing: '0.08em',
            lineHeight: 1.2,
          }}
        >
          OPEN
          <Box component="span" sx={{ fontSize: 8 }}>
            ▲
          </Box>
        </ButtonBase>
      </Box>
      <Box sx={{ height: 16, flexShrink: 0 }} aria-hidden />
    </Box>
  );
}

export function FunctionSection({ page = false }: { page?: boolean } = {}) {
  const [open, setOpen] = useState(false);
  return (
    <Section title="FUNCTION" spread joinLeft={!page} sx={page ? undefined : JOIN_TOP}>
      <Fader p={vp(VOICE.PITCH_BEND_RANGE)} label={'Bend\nRange'} scale="none" />
      <Fader p={vp(VOICE.TRANSPOSE)} label="Transpose" scale="none" bipolar />
      <HardwareParamsButton onOpen={() => setOpen(true)} />
      <HardwareParamsDialog open={open} onClose={() => setOpen(false)} />
    </Section>
  );
}

// ---- the hardware parameters ----------------------------------------------------------------------

/** The foot switch jack: SUSTAIN with PORTAMENTO_FOOT_SWITCH kept its opposite (one gesture). */
function useFootSwitch(): ParamControl {
  const sustain = useParam(VOICE.SUSTAIN);
  const porta = useParam(VOICE.PORTAMENTO_FOOT_SWITCH);
  return useMemo(
    () => ({
      param: sustain.param,
      begin: sustain.begin,
      set: sustain.set,
      end: sustain.end,
      commit: (norm: number) => {
        sustain.commit(norm);
        porta.commit(1 - norm);
      },
    }),
    [sustain, porta],
  );
}

/**
 * The TX81Z's parameters for its other controllers (the plugin's Hardware Params popover): foot
 * and breath controller ranges, each operator's EG bias sensitivity, the foot switch and reverb.
 */
function HardwareParamsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const footSwitch = useFootSwitch();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      aria-label="Hardware parameters"
      slotProps={{
        paper: {
          sx: {
            bgcolor: '#1e1e1e',
            backgroundImage: 'none',
            border: '1px solid rgba(255,255,255,0.12)',
            m: 1.5,
            p: 1.5,
            width: 'calc(100% - 24px)',
            maxWidth: 720,
          },
        },
      }}
    >
      <VoicePanel>
        <Box sx={{ display: 'flex', alignItems: 'center', mb: 1.25 }}>
          <Box sx={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.12em', color: TEXT }}>
            HARDWARE PARAMS
          </Box>
          <ButtonBase
            onClick={onClose}
            aria-label="Close"
            sx={{ ml: 'auto', width: 36, height: 30, borderRadius: 1, color: TEXT, fontSize: 18 }}
          >
            ×
          </ButtonBase>
        </Box>
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
            gridAutoRows: '210px',
            gap: 1,
          }}
        >
          <Section title="FOOT CONTROL" spread>
            <Fader p={vp(VOICE.FOOT_PITCH)} label={'Pitch\nRange'} scale="none" />
            <Fader p={vp(VOICE.FOOT_AMPLITUDE)} label={'Amp\nRange'} scale="none" />
            <Fader p={vp(VOICE.FOOT_VOLUME)} label={'Volume\nRange'} scale="none" />
          </Section>
          <Section title="BREATH CONTROL" spread>
            <Fader p={vp(VOICE.BREATH_PITCH)} label={'Pitch\nRange'} scale="none" />
            <Fader p={vp(VOICE.BREATH_AMPLITUDE)} label={'Amp\nRange'} scale="none" />
            <Fader p={vp(VOICE.BREATH_PITCH_BIAS)} label={'Pitch\nBias'} scale="none" />
            <Fader p={vp(VOICE.BREATH_EG_BIAS)} label={'EG\nBias'} scale="none" />
          </Section>
          <Section title="BREATH EG BIAS SENS" spread>
            {PANEL_OPS.map((op) => (
              <Fader key={op} p={opp(op, OP.EG_BIAS_SENSITIVITY)} label={`OP${op}`} scale="none" />
            ))}
          </Section>
          <Section title="FOOT SW / REVERB" spread>
            <Selector
              control={footSwitch}
              label={'Foot\nSW'}
              options={FOOT_SWITCH_LABELS}
              valueOrder={FOOT_SWITCH_ORDER}
              width={52}
            />
            <Fader p={vp(VOICE.REVERB_RATE)} label={'Reverb\nRate'} scale="none" />
          </Section>
        </Box>
      </VoicePanel>
    </Dialog>
  );
}

// ---- the operator rows ------------------------------------------------------------------------------

/** The rows' columns at the plugin window's full size (Synth81Z webui opLayout.ts). */
export const OP_COLUMNS =
  '64px 95px 70px 41px minmax(44px,1fr) minmax(44px,1fr) minmax(59px,1fr) minmax(44px,1fr) ' +
  'minmax(47px,1fr) minmax(207px,4fr) 59px 49px 49px';

const OP_COLUMN_LABELS: readonly string[] = [
  '',
  'Wave Form',
  'Freq',
  'Fixed\nRange',
  'Coarse',
  'Fine',
  'Detune',
  'Output',
  'Velocity\nSens',
  'Envelope Generator',
  'EG\nShift',
  'Rate\nScaling',
  'Level\nScaling',
];

/** The rows' horizontal inset (their frame and padding), so the headings sit over the columns. */
const OP_ROW_PX = '4.2px';

/** The column headings over the operator rows. */
export function OpColumnHeadings({ height }: { height: number }) {
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: OP_COLUMNS,
        px: OP_ROW_PX,
        height,
        alignItems: 'end',
      }}
    >
      {OP_COLUMN_LABELS.map((label, i) => (
        <Box
          // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list (the first heading is empty)
          key={i}
          sx={{
            fontSize: 11,
            lineHeight: 1.1,
            color: TEXT,
            textAlign: 'center',
            whiteSpace: 'pre',
            pb: '5px',
          }}
        >
          {label}
        </Box>
      ))}
    </Box>
  );
}

/** One grid cell of an operator row (a divider on its right where the plugin draws one). */
function Cell({ children, divider = false }: { children: ReactNode; divider?: boolean }) {
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'stretch',
        justifyContent: 'center',
        minWidth: 0,
        minHeight: 0,
        px: '1.2px',
        borderRight: divider ? `1px solid ${alpha(TEXT_SOFT, 0.32)}` : 'none',
      }}
    >
      {children}
    </Box>
  );
}

/** FIXED RANGE dims while the operator is a ratio (it still moves, to set it up beforehand). */
export function FixedRangeFader({ op, labelled = false }: { op: PanelOp; labelled?: boolean }) {
  const fixed = rawOf(OP_RANGES.FIXED_FREQUENCY, useOpParam(op, OP.FIXED_FREQUENCY).param?.value);
  return (
    <Box sx={{ display: 'flex', opacity: fixed ? 1 : 0.45, transition: 'opacity 140ms ease' }}>
      <Fader
        p={opp(op, OP.FIXED_FREQUENCY_RANGE)}
        label={'Fixed\nRange'}
        hideLabel={!labelled}
        scale="none"
      />
    </Box>
  );
}

export function EgKnob({
  op,
  name,
  label,
  size = 26,
}: {
  op: PanelOp;
  name: OpParam;
  label: string;
  size?: number;
}) {
  return <Knob p={opp(op, name)} label={label} size={size} labelHeight={12} />;
}

export function OperatorRow({ op, height }: { op: PanelOp; height: number }) {
  const fader = (name: OpParam, label: string) => (
    <Fader p={opp(op, name)} label={label} hideLabel scale="none" />
  );
  return (
    <Box
      aria-label={`OP${op}`}
      sx={{
        height,
        display: 'grid',
        gridTemplateColumns: OP_COLUMNS,
        gridTemplateRows: 'minmax(0, 1fr)',
        px: '3.2px',
        py: '4px',
        border: `1px solid ${alpha(OP_FRAME_COLORS[op], OP_FRAME_ALPHA)}`,
        bgcolor: alpha(OP_BACKGROUND_COLORS[op], 0.075),
        boxSizing: 'border-box',
      }}
    >
      <Cell>
        <OpNameBar op={op} />
      </Cell>
      <Cell>
        <OpWaveformPicker op={op} />
      </Cell>
      <Cell>
        <Box
          sx={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 1,
          }}
        >
          <FreqReadout op={op} />
          <Selector
            p={opp(op, OP.FIXED_FREQUENCY)}
            options={FIXED_LABELS}
            hideLabel
            centerVertically
            width={46}
          />
        </Box>
      </Cell>
      <Cell>
        <FixedRangeFader op={op} />
      </Cell>
      <Cell>{fader(OP.FREQUENCY, 'Coarse')}</Cell>
      <Cell>{fader(OP.FREQUENCY_FINE, 'Fine')}</Cell>
      <Cell divider>
        <Selector
          p={opp(op, OP.DETUNE)}
          options={DETUNE_LABELS}
          valueOrder={DETUNE_ORDER}
          hideLabel
          rows={OP_SELECTOR_ROWS}
          rowFloor={12}
        />
      </Cell>
      <Cell divider>{fader(OP.OUTPUT_LEVEL, 'Output')}</Cell>
      <Cell divider>{fader(OP.KEY_VELOCITY_SENSITIVITY, 'Velocity Sens')}</Cell>
      <Cell>
        <Box sx={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, gap: 0.25 }}>
          <Box sx={{ flex: '1 1 0', minHeight: 14 }}>
            <EgGraph op={op} />
          </Box>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', flexShrink: 0 }}>
            <EgKnob op={op} name={OP.ATTACK_RATE} label="AR" />
            <EgKnob op={op} name={OP.DECAY1_RATE} label="D1R" />
            <EgKnob op={op} name={OP.DECAY1_LEVEL} label="D1L" />
            <EgKnob op={op} name={OP.DECAY2_RATE} label="D2R" />
            <EgKnob op={op} name={OP.RELEASE_RATE} label="RR" />
          </Box>
        </Box>
      </Cell>
      <Cell divider>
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
            options={EG_SHIFT_LABELS}
            valueOrder={EG_SHIFT_ORDER}
            hideLabel
            rows={OP_SELECTOR_ROWS}
            rowFloor={12}
            width={44}
          />
        </Box>
      </Cell>
      <Cell divider>{fader(OP.RATE_SCALING, 'Rate Scaling')}</Cell>
      <Cell>{fader(OP.LEVEL_SCALING, 'Level Scaling')}</Cell>
    </Box>
  );
}
