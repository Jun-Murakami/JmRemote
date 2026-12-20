// Synth81Z's own panel controls, as its plugin window draws them (Synth81Z webui
// components/tx81z/OpWaveformPicker.tsx, OperatorRow.tsx's OpNameBar, FreqReadoutBox.tsx and the
// AMP ENABLE switches); the faders, knobs and selectors are Synth-80's (synth80/editor/panel.tsx).
// Each control subscribes to its own parameters, so a change re-renders that control only.
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { alpha, darken, lighten } from '@mui/material/styles';
import { useRef } from 'react';
import { openValueEntry, useLongPress, useParam, useParamAccess } from '../../../core';
import { monoFontFamily } from '../../../design';
import { COULD_NOT_READ, usePanelStyle, verticalGroupRadius } from '../../synth80/editor/panel';
import { normOf, OP, OP_RANGES, type OpParam, opId, type PanelOp, rawOf } from '../params';
import {
  currentCandidateIndex,
  type FreqSetting,
  fixedFrequencyHz,
  formatFreq,
  freqCandidates,
  parseFreqEntry,
  ratioForCoarseFine,
  resolveCoarse,
  stepCandidateIndex,
} from './frequency';
import { ON_OFF_LABELS, ON_OFF_ORDER, OP_COLORS, OP_WAVE_LABELS } from './labels';
import { opzWaveformPath } from './waveforms';

const TEXT_SOFT = '#a0a0a0';

/** One of an operator's parameters. */
export const useOpParam = (op: PanelOp, name: OpParam) => useParam(opId(op, name));

// ---- the operator's waveform -------------------------------------------------------------------

const GLYPH_W = 30;
const GLYPH_H = 15;

/** W1..W8 as a 2 × 4 grid of pictures (the plugin's OpWaveformPicker). */
export function OpWaveformPicker({ op }: { op: PanelOp }) {
  const { accent, locked } = usePanelStyle();
  const control = useOpParam(op, OP.WAVEFORM);
  const last = OP_WAVE_LABELS.length - 1;
  const selected = rawOf(OP_RANGES.WAVEFORM, control.param?.value);
  const disabled = locked || control.param === undefined;
  return (
    <Box
      role="radiogroup"
      aria-label={`OP${op} wave form`}
      sx={{
        display: 'grid',
        gridTemplateColumns: 'repeat(2, 1fr)',
        gridTemplateRows: 'repeat(4, 1fr)',
        gap: '2px',
        width: 84,
        height: '100%',
        minHeight: 0,
      }}
    >
      {OP_WAVE_LABELS.map((label, i) => {
        const on = i === selected;
        return (
          <ButtonBase
            disableRipple
            key={label}
            role="radio"
            aria-checked={on}
            aria-label={label}
            disabled={disabled}
            onClick={() => control.commit(i / last)}
            sx={{
              minHeight: 0,
              border: '1px solid',
              borderColor: on ? accent : alpha(TEXT_SOFT, 0.35),
              borderRadius: '2px',
              bgcolor: on ? alpha(accent, 0.22) : 'transparent',
            }}
          >
            <svg
              viewBox={`0 0 ${GLYPH_W} ${GLYPH_H}`}
              width="100%"
              height={GLYPH_H}
              aria-hidden="true"
              style={{ display: 'block' }}
            >
              <line
                x1={0}
                y1={GLYPH_H / 2}
                x2={GLYPH_W}
                y2={GLYPH_H / 2}
                stroke={alpha(TEXT_SOFT, 0.3)}
                strokeWidth={0.5}
                vectorEffect="non-scaling-stroke"
              />
              <path
                d={opzWaveformPath(i, GLYPH_W, GLYPH_H)}
                fill="none"
                stroke={on ? accent : TEXT_SOFT}
                strokeWidth={1.1}
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          </ButtonBase>
        );
      })}
    </Box>
  );
}

// ---- the operator's name bar -------------------------------------------------------------------

/** The On / Off switch in the operator's colour (outlined, the bar's fill shows through). */
export function OpEnableSwitch({ op, buttonHeight = 18 }: { op: PanelOp; buttonHeight?: number }) {
  const { locked } = usePanelStyle();
  const control = useOpParam(op, OP.OPERATOR_ENABLE);
  const color = OP_COLORS[op];
  const value = rawOf(OP_RANGES.OPERATOR_ENABLE, control.param?.value);
  const disabled = locked || control.param === undefined;
  return (
    <Box
      role="radiogroup"
      aria-label={`OP${op} on / off`}
      sx={{ display: 'flex', flexDirection: 'column' }}
    >
      {ON_OFF_LABELS.map((label, i) => {
        const v = ON_OFF_ORDER[i];
        const on = v === value;
        return (
          <ButtonBase
            disableRipple
            key={label}
            role="radio"
            aria-checked={on}
            aria-label={`OP${op} ${label}`}
            disabled={disabled}
            onClick={() => control.commit(v)}
            sx={{
              height: buttonHeight,
              fontSize: 11,
              lineHeight: 1,
              color: on ? color : TEXT_SOFT,
              fontWeight: on ? 600 : 400,
              border: `1px solid ${on ? color : alpha(color, 0.35)}`,
              mt: i === 0 ? 0 : '-1px',
              position: 'relative',
              zIndex: on ? 1 : 0,
              borderRadius: verticalGroupRadius(i, 2),
              '&.Mui-disabled': { color: on ? color : TEXT_SOFT },
            }}
          >
            {label}
          </ButtonBase>
        );
      })}
    </Box>
  );
}

/** The bar at an operator row's left: "OPn" in its colour, the On / Off switch at the bottom. */
export function OpNameBar({ op }: { op: PanelOp }) {
  const color = OP_COLORS[op];
  return (
    <Box
      sx={{
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        height: '100%',
        bgcolor: alpha(color, 0.18),
        border: `1px solid ${color}`,
        borderRadius: '3px',
        overflow: 'hidden',
      }}
    >
      <Box
        sx={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color,
          fontSize: 10.5,
          fontWeight: 700,
          letterSpacing: '0.06em',
          pointerEvents: 'none',
        }}
      >
        {`OP${op}`}
      </Box>
      <Box sx={{ mt: 'auto', p: '3px', position: 'relative' }}>
        <OpEnableSwitch op={op} />
      </Box>
    </Box>
  );
}

// ---- AMP ENABLE ----------------------------------------------------------------------------------

/** One operator's amplitude-modulation switch ("OP1" lit when on). */
export function AmpEnableToggle({ op, height = 18 }: { op: PanelOp; height?: number }) {
  const { accent, locked } = usePanelStyle();
  const control = useOpParam(op, OP.AMPLITUDE_MOD_ENABLE);
  const on = rawOf(OP_RANGES.AMPLITUDE_MOD_ENABLE, control.param?.value) === 1;
  return (
    <ButtonBase
      disableRipple
      role="switch"
      aria-checked={on}
      aria-label={`OP${op} amplitude modulation`}
      disabled={locked || control.param === undefined}
      onClick={() => control.commit(on ? 0 : 1)}
      sx={{
        width: 40,
        height,
        borderRadius: '4px',
        fontSize: 11,
        lineHeight: 1,
        border: '1px solid rgba(255,255,255,0.12)',
        color: on ? darken(accent, 0.6) : TEXT_SOFT,
        fontWeight: on ? 600 : 400,
        bgcolor: on ? lighten(accent, 0.1) : 'transparent',
        '&.Mui-disabled': { color: on ? darken(accent, 0.6) : TEXT_SOFT },
      }}
    >
      {`OP${op}`}
    </ButtonBase>
  );
}

// ---- the frequency box ---------------------------------------------------------------------------

/**
 * The drag's step: the plugin's frequency box with a modifier key held (Ctrl / Cmd / Shift), i.e.
 * the finest step the hardware can make per 6 px (FreqReadoutBox DRAG_PX_PER_FINE_STEP).
 */
const PX_PER_FINE_STEP = 6;

/** The operator's frequency setting, read now (outside render). */
function readFreq(get: (id: string) => { value: number } | undefined, op: PanelOp): FreqSetting {
  const raw = (name: OpParam) => rawOf(OP_RANGES[name], get(opId(op, name))?.value);
  return {
    fixed: raw(OP.FIXED_FREQUENCY) !== 0,
    range: raw(OP.FIXED_FREQUENCY_RANGE),
    coarse: raw(OP.FREQUENCY),
    fine: raw(OP.FREQUENCY_FINE),
  };
}

/** The operator's frequency as the panel shows it ("1.00", "440 Hz"). */
export function useOpFreqText(op: PanelOp): string {
  const fixed = useOpParam(op, OP.FIXED_FREQUENCY).param?.value;
  const range = useOpParam(op, OP.FIXED_FREQUENCY_RANGE).param?.value;
  const coarse = useOpParam(op, OP.FREQUENCY).param?.value;
  const fine = useOpParam(op, OP.FREQUENCY_FINE).param?.value;
  return formatFreq(
    rawOf(OP_RANGES.FIXED_FREQUENCY, fixed) !== 0,
    rawOf(OP_RANGES.FIXED_FREQUENCY_RANGE, range),
    rawOf(OP_RANGES.FREQUENCY, coarse),
    rawOf(OP_RANGES.FREQUENCY_FINE, fine),
  );
}

/**
 * The value box for an operator's frequency (the plugin's FreqReadoutBox entry): a ratio, or Hz
 * when fixed; the closest value the TX81Z can make is written (COARSE and FINE in one gesture).
 */
export function useFreqEntry(op: PanelOp): (anchor?: Element | null) => void {
  const coarse = useOpParam(op, OP.FREQUENCY);
  const fine = useOpParam(op, OP.FREQUENCY_FINE);
  const access = useParamAccess();
  const latest = useRef({ coarse, fine, access });
  latest.current = { coarse, fine, access };
  return (anchor) => {
    const s = readFreq(latest.current.access.get, op);
    openValueEntry({
      anchor,
      title: `OP${op} Frequency`,
      modes: [
        {
          id: 'freq',
          label: s.fixed ? 'Hz' : 'Ratio',
          initialText: s.fixed
            ? String(fixedFrequencyHz(s.range, s.coarse, s.fine))
            : ratioForCoarseFine(s.coarse, s.fine).toFixed(2),
          hint: s.fixed ? 'Fixed frequency in Hz (1.76k = 1760)' : 'Ratio (the closest one is set)',
          keyboard: 'decimal',
        },
      ],
      commit: (text) => {
        const { coarse: c, fine: f, access: a } = latest.current;
        const now = readFreq(a.get, op);
        const cands = freqCandidates(now.fixed, now.range);
        const i = parseFreqEntry(cands, text);
        if (i === null) return COULD_NOT_READ(text);
        const cand = cands[i];
        const nextCoarse = resolveCoarse(cand, now.fixed, now.coarse);
        c.begin();
        f.begin();
        if (nextCoarse !== now.coarse) c.set(normOf(OP_RANGES.FREQUENCY, nextCoarse));
        if (cand.fine !== now.fine) f.set(normOf(OP_RANGES.FREQUENCY_FINE, cand.fine));
        c.end();
        f.end();
        return null;
      },
    });
  };
}

/**
 * Steps an operator's frequency through the values the TX81Z can make (writing COARSE and FINE
 * together) from a vertical drag: up / down by the finest step, as the plugin's frequency box with
 * a modifier key held (whole ratios are on the Coarse fader). Holding it opens the value box, and
 * with tapOpens (the readout box itself) so does a tap.
 */
export function useFreqDrag(op: PanelOp, { tapOpens = false }: { tapOpens?: boolean } = {}) {
  const coarse = useOpParam(op, OP.FREQUENCY);
  const fine = useOpParam(op, OP.FREQUENCY_FINE);
  const access = useParamAccess();
  const { locked } = usePanelStyle();
  const drag = useRef<{
    y: number;
    y0: number;
    acc: number;
    moved: boolean;
    el: HTMLElement;
  } | null>(null);
  const openEntry = useFreqEntry(op);
  const longPress = useLongPress(() => {
    const d = drag.current;
    if (!d || d.moved) return;
    drag.current = null;
    coarse.end();
    fine.end();
    openEntry(d.el);
  });

  const step = (dir: 1 | -1): boolean => {
    const s = readFreq(access.get, op);
    const cands = freqCandidates(s.fixed, s.range);
    const cur = currentCandidateIndex(cands, s);
    const next = stepCandidateIndex(cands, cur, dir, true, s.fixed);
    if (next === cur) return false;
    const cand = cands[next];
    const nextCoarse = resolveCoarse(cand, s.fixed, s.coarse);
    if (nextCoarse !== s.coarse) coarse.set(normOf(OP_RANGES.FREQUENCY, nextCoarse));
    if (cand.fine !== s.fine) fine.set(normOf(OP_RANGES.FREQUENCY_FINE, cand.fine));
    return true;
  };

  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (locked || coarse.param === undefined) return;
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // The drag still follows the pointer while it stays over the box.
    }
    drag.current = { y: e.clientY, y0: e.clientY, acc: 0, moved: false, el: e.currentTarget };
    coarse.begin();
    fine.begin();
    longPress.start();
  };
  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    if (!d.moved && Math.abs(e.clientY - d.y0) >= 3) {
      d.moved = true;
      longPress.cancel();
    }
    // Up raises the frequency.
    d.acc += d.y - e.clientY;
    d.y = e.clientY;
    while (Math.abs(d.acc) >= PX_PER_FINE_STEP) {
      const dir: 1 | -1 = d.acc > 0 ? 1 : -1;
      d.acc -= dir * PX_PER_FINE_STEP;
      if (!step(dir)) {
        d.acc = 0;
        break;
      }
    }
  };
  const onPointerUp = (e: React.PointerEvent<HTMLElement>) => {
    if (longPress.consumeFired()) return;
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    coarse.end();
    fine.end();
    if (tapOpens && !d.moved && e.type === 'pointerup') openEntry(e.currentTarget);
  };
  return {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel: onPointerUp,
    disabled: locked || coarse.param === undefined,
  };
}

/** The frequency readout box over the Ratio / Fixed switch (the plugin's FreqReadoutBox). */
export function FreqReadout({ op }: { op: PanelOp }) {
  const text = useOpFreqText(op);
  const handlers = useFreqDrag(op, { tapOpens: true });
  const { disabled, ...events } = handlers;
  return (
    <Box
      role="slider"
      aria-label={`OP${op} frequency`}
      aria-valuetext={text}
      {...events}
      sx={{
        position: 'relative',
        bgcolor: '#080f06',
        boxShadow: 'inset 0 1px 3px rgba(0,0,0,0.65)',
        border: '1px solid rgba(255,255,255,0.18)',
        borderRadius: '2px',
        px: 0.6,
        py: 0.3,
        minWidth: 58,
        textAlign: 'center',
        fontFamily: monoFontFamily,
        fontSize: 12,
        lineHeight: 1.25,
        color: '#e0e0e0',
        whiteSpace: 'nowrap',
        userSelect: 'none',
        touchAction: 'none',
        cursor: disabled ? 'default' : 'ns-resize',
        // A finger-sized target around the small box.
        '&::after': { content: '""', position: 'absolute', inset: '-10px -6px' },
      }}
    >
      {text}
    </Box>
  );
}
