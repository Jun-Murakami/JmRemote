// The algorithm diagram (the plugin's AlgorithmDiagram): operator boxes in their colours, the
// modulation paths in red, OP4's feedback loop and the carriers' outputs. With captions a box is
// wide, its number on the left and a caption (the operator's frequency) on the right. Every
// algorithm is drawn on the same canvas, so switching does not resize the diagram.
import { alpha } from '@mui/material/styles';
import { monoFontFamily } from '../../../design';
import {
  type Algorithm,
  boxOf,
  FEEDBACK_OP,
  GRID_MAX,
  layoutAlgorithm,
  type OpNumber,
} from './algorithms';
import { OP_BOX_FILL_ALPHA, OP_COLORS, VOICE_STRIP } from './labels';

const GAP_X = 14;
const GAP_Y = 14;
const PAD_X = 4;
const PAD_TOP = 8;
const PAD_BOTTOM = 10;
const FEEDBACK_ARM = 8;
const CAPTION_BOX_W = 3.4;
const CAPTION_BOX_H = 1.15;
const CAPTION_NUMBER_CELL = 0.85;
const CAPTION_CHAR_EM = 0.58;
const CAPTION_SIDE_PAD = 1.5;
const TEXT = '#e0e0e0';
const TEXT_SOFT = '#a0a0a0';

function boxDims(boxSize: number, captions: boolean) {
  return captions
    ? { w: boxSize * CAPTION_BOX_W, h: boxSize * CAPTION_BOX_H }
    : { w: boxSize, h: boxSize };
}

/** The canvas every algorithm is drawn on (the largest one's size). */
export function algorithmCanvasSize(boxSize: number, captions: boolean) {
  const { w, h } = boxDims(boxSize, captions);
  return {
    w: PAD_X + GRID_MAX.cols * (w + GAP_X) + w + PAD_X + FEEDBACK_ARM,
    h: PAD_TOP + (GRID_MAX.rows - 1) * (h + GAP_Y) + h + PAD_BOTTOM,
  };
}

export function AlgorithmDiagram({
  algorithm,
  boxSize = 18,
  captions,
  captionFontSize,
  selected = false,
}: {
  algorithm: Algorithm;
  boxSize?: number;
  /** Text beside each operator's number (its frequency); none draws square boxes. */
  captions?: Partial<Record<OpNumber, string>>;
  captionFontSize?: number;
  /** Fuller boxes (the picker's current algorithm). */
  selected?: boolean;
}) {
  const layout = layoutAlgorithm(algorithm);
  const withCaptions = captions !== undefined;
  const { w: boxW, h: boxH } = boxDims(boxSize, withCaptions);
  const stepX = boxW + GAP_X;
  const stepY = boxH + GAP_Y;
  const width = PAD_X + layout.maxCol * stepX + boxW + PAD_X + FEEDBACK_ARM;
  const height = PAD_TOP + (layout.rows - 1) * stepY + boxH + PAD_BOTTOM;
  const canvas = algorithmCanvasSize(boxSize, withCaptions);
  // Centred across, on the canvas's bottom (the carriers' row stays put).
  const offsetX = (canvas.w - width) / 2;
  const offsetY = canvas.h - height;
  const boxX = (col: number) => PAD_X + col * stepX;
  const boxY = (row: number) => PAD_TOP + (layout.rows - 1 - row) * stepY;
  const centerX = (col: number) => boxX(col) + boxW / 2;
  const centerY = (row: number) => boxY(row) + boxH / 2;
  const fill = selected ? OP_BOX_FILL_ALPHA * 2 : OP_BOX_FILL_ALPHA;
  const fb = boxOf(layout, FEEDBACK_OP);

  return (
    <svg
      viewBox={`0 0 ${canvas.w} ${canvas.h}`}
      preserveAspectRatio="xMidYMax meet"
      width="100%"
      height="100%"
      role="img"
      aria-label={`Algorithm ${algorithm.label}`}
      style={{ display: 'block', overflow: 'visible' }}
    >
      <g transform={`translate(${offsetX} ${offsetY})`}>
        {algorithm.modulations.map((m) => {
          const from = boxOf(layout, m.from);
          const to = boxOf(layout, m.to);
          const x1 = centerX(from.col);
          const y1 = boxY(from.row) + boxH;
          const x2 = centerX(to.col);
          const y2 = boxY(to.row);
          const mid = (y1 + y2) / 2;
          const d =
            Math.abs(x1 - x2) < 0.01
              ? `M ${x1} ${y1} L ${x2} ${y2}`
              : `M ${x1} ${y1} L ${x1} ${mid} L ${x2} ${mid} L ${x2} ${y2}`;
          return (
            <path
              key={`${m.from}-${m.to}`}
              d={d}
              fill="none"
              stroke={VOICE_STRIP}
              strokeWidth={2.8}
            />
          );
        })}
        <path
          d={`M ${boxX(fb.col) + boxW} ${boxY(fb.row) + boxH * 0.3} L ${boxX(fb.col) + boxW + FEEDBACK_ARM} ${boxY(fb.row) + boxH * 0.3} L ${boxX(fb.col) + boxW + FEEDBACK_ARM} ${boxY(fb.row) - 4} L ${centerX(fb.col)} ${boxY(fb.row) - 4} L ${centerX(fb.col)} ${boxY(fb.row)}`}
          fill="none"
          stroke={VOICE_STRIP}
          strokeWidth={2.4}
        />
        {algorithm.carriers.map((op) => {
          const b = boxOf(layout, op);
          const x = centerX(b.col);
          const y = boxY(b.row) + boxH;
          return (
            <path
              key={`out-${op}`}
              d={`M ${x} ${y} L ${x} ${y + 6}`}
              stroke={TEXT_SOFT}
              strokeWidth={2.8}
            />
          );
        })}
        {layout.boxes.map((b) => {
          const x = boxX(b.col);
          const y = boxY(b.row);
          const color = OP_COLORS[b.op];
          const numberCell = boxSize * CAPTION_NUMBER_CELL;
          const caption = captions?.[b.op] ?? '';
          const fontSize = Math.min(captionFontSize ?? boxSize * 0.6, boxH * 0.82);
          const cellX = x + numberCell;
          const cellW = boxW - numberCell;
          const maxWidth = cellW - 2 * CAPTION_SIDE_PAD;
          const squeeze = caption.length * CAPTION_CHAR_EM * fontSize > maxWidth;
          return (
            <g key={b.op}>
              <rect
                x={x}
                y={y}
                width={boxW}
                height={boxH}
                rx={3}
                fill={alpha(color, fill)}
                stroke={color}
                strokeWidth={1.2}
              />
              <text
                x={withCaptions ? x + numberCell / 2 : centerX(b.col)}
                y={centerY(b.row)}
                textAnchor="middle"
                dominantBaseline="central"
                fill={color}
                style={{ fontSize: withCaptions ? boxSize * 0.72 : boxSize, fontWeight: 500 }}
              >
                {b.op}
              </text>
              {withCaptions && (
                <>
                  <line
                    x1={cellX}
                    y1={y + 2}
                    x2={cellX}
                    y2={y + boxH - 2}
                    stroke={color}
                    strokeOpacity={0.35}
                    strokeWidth={1}
                  />
                  <text
                    x={cellX + cellW / 2}
                    y={centerY(b.row)}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill={TEXT}
                    textLength={squeeze ? maxWidth : undefined}
                    lengthAdjust={squeeze ? 'spacingAndGlyphs' : undefined}
                    style={{ fontSize, fontFamily: monoFontFamily, letterSpacing: '-0.02em' }}
                  >
                    {caption}
                  </text>
                </>
              )}
            </g>
          );
        })}
      </g>
    </svg>
  );
}
