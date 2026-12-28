// ALG page: the algorithm drawn large, each operator's box holding its On / Off and a frequency
// knob (the frequency box's drag: up / down by the finest step, as the plugin's with a modifier
// key), with the algorithm's ◀ ▶ and picker and Feedback beside it.
//
// The boards are laid out in screen px for the space at hand (no page scaling): the boxes are as
// large as the current algorithm allows, tall (knob under the name) when the space is tall and
// wide (knob beside the name) when it is wide.
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { alpha } from '@mui/material/styles';
import { useEffect, useState } from 'react';
import { useActiveInstance, useParam, useParamSelect } from '../../../core';
import { monoFontFamily } from '../../../design';
import { Fader, KnobArc, Section, usePanelStyle } from '../../synth80/editor/panel';
import { metalFaceplateSx, prepareBrushedNoise } from '../../synth80fx/lcd';
import {
  normOf,
  OP,
  OP_RANGES,
  PANEL_OPS,
  type PanelOp,
  rawOf,
  VOICE,
  VOICE_RANGES,
} from '../params';
import { AlgorithmDiagram } from './AlgorithmDiagram';
import { AlgorithmPicker } from './AlgorithmPicker';
import {
  ALGORITHMS,
  type Algorithm,
  algorithmIndex,
  FEEDBACK_OP,
  layoutAlgorithm,
} from './algorithms';
import { currentCandidateIndex, freqCandidates } from './frequency';
import { useElementSize } from './hooks';
import { OP_BOX_FILL_ALPHA, OP_COLORS, VOICE_STRIP } from './labels';
import { useFreqDrag, useFreqEntry, useOpFreqText, useOpParam } from './parts';
import { VoicePanel } from './sections';

const TEXT = '#e0e0e0';
const TEXT_SOFT = '#a0a0a0';

// ---- the board's geometry ------------------------------------------------------------------------

/** Between columns: less when four share a row (algorithm 8). */
const gapX = (cols: number) => (cols >= 4 ? 10 : 18);
/** OP4's feedback arm, right of its box. */
const FB_ARM = 16;
const SIDE_PAD = 4;

/** The room around the rows of boxes. */
interface Spacing {
  /** The feedback loop above OP4's box. */
  top: number;
  /** Between rows, for the modulation paths. */
  gap: number;
  /** The carriers' outputs under the bottom row. */
  out: number;
}
/** With enough height; less between rows when four share it. */
const roomySpacing = (rows: number): Spacing => ({ top: 14, gap: rows >= 4 ? 16 : 26, out: 14 });
/** The least the paths can still be drawn in (a small phone in landscape). */
const TIGHT_SPACING: Spacing = { top: 11, gap: 8, out: 8 };
/** One-line boxes keep this height as long as closing up the rows makes room for it. */
const LINE_BOX_H = 32;
/** The same for wide boxes, their content set closer (OperatorBox): three boxes side by side
 *  (algorithms 6 and 7) are too narrow for one line. */
const LOW_WIDE_BOX_H = 40;

/**
 * The room around `rows` rows on a board `height` px high. The board never scrolls: when boxes of
 * `boxH` do not fit with the usual room, the rows close up first, and only then do the boxes get
 * lower.
 */
function spacingFor(rows: number, height: number, boxH: number): Spacing {
  const roomy = roomySpacing(rows);
  const tight = TIGHT_SPACING;
  const needed = (s: Spacing) => s.top + s.out + (rows - 1) * s.gap + rows * boxH;
  const t = Math.min(1, Math.max(0, (needed(roomy) - height) / (needed(roomy) - needed(tight))));
  const mix = (a: number, b: number) => a + (b - a) * t;
  return {
    top: mix(roomy.top, tight.top),
    gap: mix(roomy.gap, tight.gap),
    out: mix(roomy.out, tight.out),
  };
}

/**
 * tall: the knob under the name; wide: beside it; line: everything on one line (a short screen in
 * landscape with four rows, e.g. algorithm 1 on a small phone).
 */
export type BoxStyle = 'tall' | 'wide' | 'line';
const STYLES: readonly BoxStyle[] = ['tall', 'wide', 'line'];
/** Width / height a box may take in each style. */
const ASPECT: Record<BoxStyle, { min: number; max: number }> = {
  tall: { min: 0.5, max: 0.95 },
  wide: { min: 1.8, max: 3 },
  line: { min: 3.6, max: 6 },
};
/** The smallest box its content fits in (a narrow tall box stacks it all: see OperatorBox). */
const MIN_BOX: Record<BoxStyle, { w: number; h: number }> = {
  tall: { w: 48, h: 100 },
  wide: { w: 132, h: 52 },
  line: { w: 160, h: 16 },
};
/** A low box stays this wide where it can: its content gets lower, not narrower (the longest
 *  value is "32.64 kHz"). */
const LOW_BOX_W: Record<BoxStyle, number> = { tall: 0, wide: 140, line: 192 };
const MAX_H: Record<BoxStyle, number> = { tall: 250, wide: 120, line: 48 };
/** Prefer the roomier styles when they fit about as large. */
const STYLE_WEIGHT: Record<BoxStyle, number> = { tall: 1, wide: 1, line: 0.6 };

export interface BoardGeometry {
  style: BoxStyle;
  w: number;
  h: number;
  /** The length of the carriers' outputs, with a little room under them. */
  out: number;
  /** Each operator's box, top-left, in the board's px. */
  boxes: Record<PanelOp, { x: number; y: number }>;
}

/** Lays `algorithm` out on a w × h board: the box style and size that give the largest boxes. */
export function boardGeometry(algorithm: Algorithm, width: number, height: number): BoardGeometry {
  const layout = layoutAlgorithm(algorithm);
  const cols = layout.maxCol + 1;
  const rows = layout.rows;
  const gx = gapX(cols);
  const maxW = (width - 2 * SIDE_PAD - FB_ARM - (cols - 1) * gx) / cols;
  const lowestH = maxW >= MIN_BOX.line.w ? LINE_BOX_H : LOW_WIDE_BOX_H;
  const { top, gap: gy, out } = spacingFor(rows, height, lowestH);
  const maxH = (height - top - out - (rows - 1) * gy) / rows;
  const sizeFor = (style: BoxStyle) => {
    const { min, max } = ASPECT[style];
    let h = Math.max(0, Math.min(maxH, MAX_H[style]));
    const w = Math.max(0, Math.min(maxW, Math.max(h * max, LOW_BOX_W[style])));
    // Not narrower than the style allows: lower instead.
    if (w < h * min) h = w / min;
    const fits = w >= MIN_BOX[style].w && h >= MIN_BOX[style].h;
    return { style, w, h, score: w * h * (fits ? 1 : 0.1) * STYLE_WEIGHT[style] };
  };
  const best = STYLES.map(sizeFor).reduce((a, b) => (b.score > a.score ? b : a));
  const { w, h } = best;
  const layoutW = cols * w + (cols - 1) * gx + FB_ARM;
  const layoutH = top + rows * h + (rows - 1) * gy + out;
  const x0 = (width - layoutW) / 2;
  const y0 = (height - layoutH) / 2 + top;
  const boxes = {} as Record<PanelOp, { x: number; y: number }>;
  for (const b of layout.boxes) {
    boxes[b.op] = { x: x0 + b.col * (w + gx), y: y0 + (rows - 1 - b.row) * (h + gy) };
  }
  return { style: best.style, w, h, out, boxes };
}

// ---- an operator's box ----------------------------------------------------------------------------

/** The frequency's place among the values the operator can take (log scale), for the knob. */
function useFreqKnobValue(op: PanelOp): number {
  const fixedN = useOpParam(op, OP.FIXED_FREQUENCY).param?.value;
  const rangeN = useOpParam(op, OP.FIXED_FREQUENCY_RANGE).param?.value;
  const coarseN = useOpParam(op, OP.FREQUENCY).param?.value;
  const fineN = useOpParam(op, OP.FREQUENCY_FINE).param?.value;
  const fixed = rawOf(OP_RANGES.FIXED_FREQUENCY, fixedN) !== 0;
  const range = rawOf(OP_RANGES.FIXED_FREQUENCY_RANGE, rangeN);
  const coarse = rawOf(OP_RANGES.FREQUENCY, coarseN);
  const fine = rawOf(OP_RANGES.FREQUENCY_FINE, fineN);
  const cands = freqCandidates(fixed, range);
  const i = currentCandidateIndex(cands, { fixed, range, coarse, fine });
  const lo = cands[0]?.value ?? 1;
  const hi = cands.at(-1)?.value ?? 1;
  const v = cands[i]?.value ?? lo;
  return hi > lo && lo > 0 ? Math.log(v / lo) / Math.log(hi / lo) : 0;
}

/** On / Off as one switch, lit in the operator's colour. */
function EnableToggle({ op, height }: { op: PanelOp; height: number }) {
  const { locked } = usePanelStyle();
  const control = useOpParam(op, OP.OPERATOR_ENABLE);
  const on = rawOf(OP_RANGES.OPERATOR_ENABLE, control.param?.value) === 1;
  const color = OP_COLORS[op];
  return (
    <ButtonBase
      disableRipple
      role="switch"
      aria-checked={on}
      aria-label={`OP${op} ${on ? 'on' : 'off'}`}
      disabled={locked || control.param === undefined}
      onClick={() => control.commit(normOf(OP_RANGES.OPERATOR_ENABLE, on ? 0 : 1))}
      sx={{
        height,
        minWidth: 36,
        px: 1,
        borderRadius: `${height / 2}px`,
        border: `1px solid ${on ? color : alpha(color, 0.45)}`,
        bgcolor: on ? color : 'transparent',
        color: on ? '#141414' : alpha(color, 0.85),
        fontSize: Math.min(11, height - 2),
        fontWeight: 700,
        letterSpacing: '0.08em',
        lineHeight: 1,
        // A finger-sized target around the small switch.
        position: 'relative',
        '&::after': { content: '""', position: 'absolute', inset: '-8px -4px' },
      }}
    >
      {on ? 'ON' : 'OFF'}
    </ButtonBase>
  );
}

function FreqKnob({ op, size }: { op: PanelOp; size: number }) {
  const { disabled, ...events } = useFreqDrag(op);
  const text = useOpFreqText(op);
  const value = useFreqKnobValue(op);
  return (
    <Box
      role="slider"
      aria-label={`OP${op} frequency`}
      aria-valuetext={text}
      {...events}
      sx={{
        touchAction: 'none',
        cursor: disabled ? 'default' : 'ns-resize',
        // A finger-sized target around small knobs.
        p: '6px',
        m: '-6px',
      }}
    >
      <KnobArc value={value} size={size} color={OP_COLORS[op]} />
    </Box>
  );
}

/** The frequency above the knob (beside it in a wide box): tapping it opens the value box. */
function FreqText({ op, fontSize }: { op: PanelOp; fontSize: number }) {
  const text = useOpFreqText(op);
  const openEntry = useFreqEntry(op);
  const { locked } = usePanelStyle();
  return (
    <Box
      component="button"
      type="button"
      aria-label={`OP${op} frequency value`}
      disabled={locked}
      onClick={(e: React.MouseEvent<HTMLElement>) => openEntry(e.currentTarget)}
      sx={{
        p: 0,
        m: 0,
        border: 'none',
        bgcolor: 'transparent',
        fontFamily: monoFontFamily,
        fontSize,
        lineHeight: 1.1,
        color: TEXT,
        whiteSpace: 'nowrap',
        cursor: locked ? 'default' : 'pointer',
        touchAction: 'manipulation',
        position: 'relative',
        // A finger-sized target around the short text.
        '&::after': { content: '""', position: 'absolute', inset: '-8px -6px' },
      }}
    >
      {text}
    </Box>
  );
}

function OperatorBox({ op, style, w, h }: { op: PanelOp; style: BoxStyle; w: number; h: number }) {
  const color = OP_COLORS[op];
  const on =
    rawOf(OP_RANGES.OPERATOR_ENABLE, useOpParam(op, OP.OPERATOR_ENABLE).param?.value) === 1;
  const tall = style === 'tall';
  /** A narrow tall box (four in a row on a phone): the name over the switch. */
  const narrow = tall && w < 76;
  const line = style === 'line';
  /** A wide box lower than its usual content: the same content, set closer. */
  const low = style === 'wide' && h < MIN_BOX.wide.h;
  const knob = Math.round(
    tall
      ? Math.min(w * 0.62, h * (narrow ? 0.32 : 0.42))
      : line
        ? Math.max(h - 8, Math.min(LINE_BOX_H - 8, h - 4))
        : // In a low box, what the switch and the longest value ("32.64 kHz") leave of the width.
          Math.min(h * 0.72, w * 0.32, low ? w - 114 : w),
  );
  const fontSize = Math.round(line ? 12 : Math.max(10, Math.min(16, (tall ? w : h) * 0.16)));
  const name = (
    <Box
      sx={{
        color,
        fontWeight: 700,
        fontSize: fontSize - 1,
        letterSpacing: '0.06em',
        ...(low && { lineHeight: 1 }),
      }}
    >
      {`OP${op}`}
    </Box>
  );
  return (
    <Box
      aria-label={`OP${op}`}
      sx={{
        position: 'absolute',
        boxSizing: 'border-box',
        border: `1.5px solid ${color}`,
        borderRadius: '6px',
        bgcolor: alpha(color, OP_BOX_FILL_ALPHA),
        display: 'flex',
        flexDirection: tall ? 'column' : 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        p: narrow
          ? '6px 3px 8px'
          : tall
            ? '6px 6px 8px'
            : line
              ? '0 8px'
              : low
                ? '2px 6px'
                : '6px 10px',
        gap: tall ? 0.5 : low ? 0.75 : 1,
      }}
      style={{ width: w, height: h }}
    >
      {tall ? (
        <>
          <Box
            sx={{
              display: 'flex',
              flexDirection: narrow ? 'column' : 'row',
              alignItems: 'center',
              gap: narrow ? 0.5 : 0.75,
            }}
          >
            {name}
            <EnableToggle op={op} height={narrow ? 20 : 22} />
          </Box>
          <Box
            sx={{
              opacity: on ? 1 : 0.4,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 0.5,
            }}
          >
            <FreqText op={op} fontSize={fontSize} />
            <FreqKnob op={op} size={knob} />
          </Box>
        </>
      ) : line ? (
        <>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
            {name}
            <EnableToggle op={op} height={Math.min(22, h - 6)} />
          </Box>
          <Box sx={{ opacity: on ? 1 : 0.4, display: 'flex', alignItems: 'center', gap: 1 }}>
            <FreqKnob op={op} size={knob} />
            <Box sx={{ minWidth: fontSize * 3.6 }}>
              <FreqText op={op} fontSize={fontSize} />
            </Box>
          </Box>
        </>
      ) : (
        <>
          <Box
            sx={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: low ? 0.25 : 0.75,
            }}
          >
            {name}
            <EnableToggle op={op} height={low ? Math.min(22, h - 22) : 22} />
          </Box>
          <Box
            sx={{
              opacity: on ? 1 : 0.4,
              display: 'flex',
              alignItems: 'center',
              gap: low ? 0.75 : 1.25,
            }}
          >
            <FreqKnob op={op} size={knob} />
            <Box sx={{ minWidth: fontSize * (low ? 3.6 : 4) }}>
              <FreqText op={op} fontSize={fontSize} />
            </Box>
          </Box>
        </>
      )}
    </Box>
  );
}

// ---- the board ---------------------------------------------------------------------------------------

function Board({ algorithm, feedbackOn }: { algorithm: Algorithm; feedbackOn: boolean }) {
  const [measure, size] = useElementSize();
  const g = boardGeometry(algorithm, size.w, size.h);
  const ready = size.w > 0 && size.h > 0 && g.h > 0;
  const cx = (op: PanelOp) => g.boxes[op].x + g.w / 2;
  const top = (op: PanelOp) => g.boxes[op].y;
  const bottom = (op: PanelOp) => g.boxes[op].y + g.h;
  const fb = g.boxes[FEEDBACK_OP];
  return (
    <Box ref={measure} sx={{ position: 'relative', flex: 1, minWidth: 0 }}>
      {ready && (
        <>
          <svg
            width={size.w}
            height={size.h}
            aria-hidden
            style={{ position: 'absolute', inset: 0, overflow: 'visible' }}
          >
            {algorithm.modulations.map((m) => {
              const x1 = cx(m.from);
              const y1 = bottom(m.from);
              const x2 = cx(m.to);
              const y2 = top(m.to);
              const mid = (y1 + y2) / 2;
              const d =
                Math.abs(x1 - x2) < 0.5
                  ? `M ${x1} ${y1} L ${x2} ${y2}`
                  : `M ${x1} ${y1} L ${x1} ${mid} L ${x2} ${mid} L ${x2} ${y2}`;
              return (
                <path
                  key={`${m.from}-${m.to}`}
                  d={d}
                  fill="none"
                  stroke={VOICE_STRIP}
                  strokeWidth={3}
                />
              );
            })}
            <path
              d={`M ${fb.x + g.w} ${fb.y + g.h * 0.3} h ${FB_ARM * 0.75} V ${fb.y - 9} H ${cx(FEEDBACK_OP)} V ${fb.y}`}
              fill="none"
              stroke={VOICE_STRIP}
              strokeWidth={2.5}
              strokeDasharray={feedbackOn ? undefined : '4 4'}
              opacity={feedbackOn ? 1 : 0.5}
            />
            {algorithm.carriers.map((op) => (
              <path
                key={`out-${op}`}
                d={`M ${cx(op)} ${bottom(op)} v ${g.out - 4}`}
                stroke={TEXT_SOFT}
                strokeWidth={3}
              />
            ))}
          </svg>
          {PANEL_OPS.map((op) => (
            <Box
              key={op}
              sx={{ position: 'absolute', left: 0, top: 0 }}
              style={{ transform: `translate(${g.boxes[op].x}px, ${g.boxes[op].y}px)` }}
            >
              <OperatorBox op={op} style={g.style} w={g.w} h={g.h} />
            </Box>
          ))}
        </>
      )}
    </Box>
  );
}

// ---- the algorithm's ◀ ▶ and picker ---------------------------------------------------------------

function StepButton({
  dir,
  disabled,
  onClick,
}: {
  dir: -1 | 1;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <ButtonBase
      onClick={onClick}
      disabled={disabled}
      aria-label={dir < 0 ? 'Previous algorithm' : 'Next algorithm'}
      sx={{
        width: 40,
        height: 40,
        flexShrink: 0,
        borderRadius: '6px',
        border: '1px solid rgba(255,255,255,0.25)',
        bgcolor: '#2a2a2a',
        color: TEXT,
        fontSize: 14,
        '&.Mui-disabled': { opacity: 0.3 },
      }}
    >
      {dir < 0 ? '◀' : '▶'}
    </ButtonBase>
  );
}

/** The page's height (its strip included) that ◀, the picker and ▶ need one above the other. */
const CHOOSER_COLUMN_MIN_H = 212;

/**
 * row: ◀ picker ▶; column: one above the other; compact: the picker over ◀ ▶ (a small phone in
 * landscape, too low for the column).
 */
type ChooserLayout = 'row' | 'column' | 'compact';

function AlgorithmChooser({ layout }: { layout: ChooserLayout }) {
  const control = useParam(VOICE.ALGORITHM);
  const { missing } = useActiveInstance();
  const [open, setOpen] = useState(false);
  const index = algorithmIndex(control.param?.value ?? 0);
  const algorithm = ALGORITHMS[index];
  const disabled = missing || control.param === undefined;
  const last = ALGORITHMS.length - 1;
  const select = (i: number) => control.commit(Math.min(last, Math.max(0, i)) / last);
  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: layout === 'column' ? 'column' : 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 1,
        flexShrink: 0,
        ...(layout === 'compact' && { flexWrap: 'wrap', alignContent: 'center', width: 88 }),
      }}
    >
      <StepButton dir={-1} disabled={disabled || index === 0} onClick={() => select(index - 1)} />
      <ButtonBase
        disableRipple
        disabled={disabled}
        onClick={() => setOpen(true)}
        aria-label={`Algorithm ${algorithm.label}: choose another`}
        sx={{
          gap: 1,
          px: 1,
          height: layout === 'column' ? 'auto' : 48,
          py: layout === 'column' ? 0.75 : 0,
          flexDirection: layout === 'column' ? 'column' : 'row',
          ...(layout === 'compact' && { order: -1, width: '100%' }),
          borderRadius: '6px',
          border: `1px solid ${alpha(TEXT_SOFT, 0.3)}`,
        }}
      >
        <Box sx={{ width: 44, height: 40 }}>
          <AlgorithmDiagram algorithm={algorithm} boxSize={14} selected />
        </Box>
        <Box sx={{ fontFamily: monoFontFamily, fontSize: 20, color: TEXT, lineHeight: 1 }}>
          {algorithm.label}
        </Box>
      </ButtonBase>
      <StepButton dir={1} disabled={disabled || index === last} onClick={() => select(index + 1)} />
      <AlgorithmPicker open={open} value={index} onSelect={select} onClose={() => setOpen(false)} />
    </Box>
  );
}

/**
 * The board, following ALGORITHM and whether FEEDBACK is on by itself (useParamSelect): a Feedback
 * drag redraws the board only when feedback turns on or off, not the whole page every step.
 */
function LiveBoard() {
  const algorithm = useParamSelect(
    VOICE.ALGORITHM,
    (p) => ALGORITHMS[algorithmIndex(p?.value ?? 0)],
  );
  const feedbackOn = useParamSelect(
    VOICE.FEEDBACK,
    (p) => rawOf(VOICE_RANGES.FEEDBACK, p?.value) > 0,
  );
  return <Board algorithm={algorithm} feedbackOn={feedbackOn} />;
}

// ---- the page -------------------------------------------------------------------------------------

export function AlgPage() {
  // One justified effect: the faceplate's noise bitmap is drawn once (a canvas, outside React).
  useEffect(prepareBrushedNoise, []);
  const [measure, size] = useElementSize();
  const portrait = size.w < size.h;
  // The ◀ ▶ and Feedback grow with the screen as the other pages' controls do (a tablet: ×1.6).
  const sideZoom = Math.min(1.6, Math.max(1, Math.min(size.w, size.h) / 420));
  return (
    <VoicePanel>
      <Box
        ref={measure}
        sx={{
          flex: 1,
          minHeight: 0,
          minWidth: 0,
          display: 'flex',
          borderRadius: 1,
          bgcolor: '#0b0b0b',
          p: '10px',
          ...metalFaceplateSx,
        }}
      >
        <Section title="ALGORITHM" sx={{ flex: 1, minWidth: 0 }}>
          <Box
            sx={{
              flex: 1,
              minWidth: 0,
              minHeight: 0,
              display: 'flex',
              flexDirection: portrait ? 'column' : 'row',
              gap: 1,
              pt: 0.5,
            }}
          >
            <Box sx={{ display: 'flex', justifyContent: 'center' }} style={{ zoom: sideZoom }}>
              <AlgorithmChooser
                layout={portrait ? 'row' : size.h < CHOOSER_COLUMN_MIN_H ? 'compact' : 'column'}
              />
            </Box>
            <Box
              sx={{
                flex: 1,
                minHeight: 0,
                minWidth: 0,
                display: 'flex',
                gap: 1,
              }}
            >
              <LiveBoard />
              {/* Room on the right: the label is wider than the fader. */}
              <Box sx={{ display: 'flex', flexShrink: 0, pr: '4px' }} style={{ zoom: sideZoom }}>
                <Fader p={{ id: VOICE.FEEDBACK }} label="Feedback" scale="none" />
              </Box>
            </Box>
          </Box>
        </Section>
      </Box>
    </VoicePanel>
  );
}
