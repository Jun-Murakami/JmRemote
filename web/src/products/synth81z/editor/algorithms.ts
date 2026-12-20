// The TX81Z's 8 algorithms and how the panel draws them, after the plugin (Synth81Z webui
// components/tx81z/algorithms.ts, algorithmLayout.ts and flowLanes.ts):
//  - the diagram: carriers on the bottom row, each modulator one row above its deepest target,
//    columns centred over the targets and pushed right on overlap;
//  - the lanes beside the operator rows: modulation paths on the left (OP4's feedback loop on the
//    far left), carrier outputs on the right.

export type OpNumber = 1 | 2 | 3 | 4;
export const ALL_OPS: readonly OpNumber[] = [1, 2, 3, 4];

export interface Algorithm {
  /** The panel's number, 1..8. */
  label: number;
  modulations: { from: OpNumber; to: OpNumber }[];
  carriers: OpNumber[];
}

export const ALGORITHMS: readonly Algorithm[] = [
  {
    label: 1,
    modulations: [
      { from: 4, to: 3 },
      { from: 3, to: 2 },
      { from: 2, to: 1 },
    ],
    carriers: [1],
  },
  {
    label: 2,
    modulations: [
      { from: 4, to: 2 },
      { from: 3, to: 2 },
      { from: 2, to: 1 },
    ],
    carriers: [1],
  },
  {
    label: 3,
    modulations: [
      { from: 4, to: 1 },
      { from: 3, to: 2 },
      { from: 2, to: 1 },
    ],
    carriers: [1],
  },
  {
    label: 4,
    modulations: [
      { from: 4, to: 3 },
      { from: 3, to: 1 },
      { from: 2, to: 1 },
    ],
    carriers: [1],
  },
  {
    label: 5,
    modulations: [
      { from: 4, to: 3 },
      { from: 2, to: 1 },
    ],
    carriers: [3, 1],
  },
  {
    label: 6,
    modulations: [
      { from: 4, to: 3 },
      { from: 4, to: 2 },
      { from: 4, to: 1 },
    ],
    carriers: [3, 2, 1],
  },
  { label: 7, modulations: [{ from: 4, to: 3 }], carriers: [3, 2, 1] },
  { label: 8, modulations: [], carriers: [4, 3, 2, 1] },
];

/** Only OP4 has feedback on the TX81Z. */
export const FEEDBACK_OP: OpNumber = 4;

/** The algorithm of a normalized ALGORITHM value. */
export function algorithmIndex(norm: number): number {
  const last = ALGORITHMS.length - 1;
  const n = Number.isFinite(norm) ? Math.min(1, Math.max(0, norm)) : 0;
  return Math.round(n * last);
}

export const algorithmAt = (norm: number): Algorithm => ALGORITHMS[algorithmIndex(norm)];

export const isCarrier = (a: Algorithm, op: OpNumber): boolean => a.carriers.includes(op);

// ---- the diagram ------------------------------------------------------------------------------

export interface OpBox {
  op: OpNumber;
  /** 0 = the carriers' row (the bottom). */
  row: number;
  col: number;
}

export interface AlgorithmLayout {
  boxes: OpBox[];
  rows: number;
  maxCol: number;
}

export function layoutAlgorithm(algorithm: Algorithm): AlgorithmLayout {
  const row = new Map<OpNumber, number>();
  for (const op of algorithm.carriers) row.set(op, 0);
  for (const op of ALL_OPS) {
    if (row.has(op)) continue;
    const targets = algorithm.modulations.filter((m) => m.from === op).map((m) => m.to);
    const deepest = targets.reduce((acc, t) => Math.max(acc, row.get(t) ?? 0), -1);
    row.set(op, deepest + 1);
  }

  const col = new Map<OpNumber, number>();
  const maxRow = Math.max(...ALL_OPS.map((op) => row.get(op) ?? 0));
  [...algorithm.carriers]
    .sort((a, b) => a - b)
    .forEach((op, i) => {
      col.set(op, i);
    });
  for (let r = 1; r <= maxRow; r++) {
    const inRow = ALL_OPS.filter((op) => row.get(op) === r);
    const wanted = new Map<OpNumber, number>();
    for (const op of inRow) {
      const targets = algorithm.modulations
        .filter((m) => m.from === op)
        .map((m) => col.get(m.to))
        .filter((c): c is number => c !== undefined);
      wanted.set(op, targets.length ? targets.reduce((a, b) => a + b, 0) / targets.length : 0);
    }
    const ordered = [...inRow].sort((a, b) => (wanted.get(a) ?? 0) - (wanted.get(b) ?? 0));
    let last = Number.NEGATIVE_INFINITY;
    for (const op of ordered) {
      const want = wanted.get(op) ?? 0;
      const placed = want <= last ? last + 1 : want;
      col.set(op, placed);
      last = placed;
    }
  }

  const boxes = ALL_OPS.map((op) => ({ op, row: row.get(op) ?? 0, col: col.get(op) ?? 0 }));
  return { boxes, rows: maxRow + 1, maxCol: Math.max(...boxes.map((b) => b.col)) };
}

export function boxOf(layout: AlgorithmLayout, op: OpNumber): OpBox {
  const found = layout.boxes.find((b) => b.op === op);
  if (!found) throw new Error(`operator ${op} not in layout`);
  return found;
}

/** The largest grid any algorithm needs (every diagram is drawn on the same canvas). */
export const GRID_MAX = ALGORITHMS.reduce(
  (acc, a) => {
    const l = layoutAlgorithm(a);
    return { cols: Math.max(acc.cols, l.maxCol), rows: Math.max(acc.rows, l.rows) };
  },
  { cols: 0, rows: 0 },
);

// ---- the lanes beside the operator rows ---------------------------------------------------------

const FEEDBACK_LANE_X = 4;
const MOD_LANE_MIN_X = 12;
const LANE_INSET = 12;
const MAX_LANE_STEP = 12;
/** A path leaves a row a little above its centre and enters a little below it. */
export const LANE_IO_OFFSET = 4;

export interface LanePath {
  key: string;
  d: string;
}

/** Modulation paths in the left lane (`rowCenters[i]` = OP(i+1)'s row centre, `width` = lane). */
export function modulationPaths(a: Algorithm, rowCenters: number[], width: number): LanePath[] {
  const n = a.modulations.length;
  if (n === 0) return [];
  const innerX = width - LANE_INSET;
  const step = n > 1 ? Math.min(MAX_LANE_STEP, (innerX - MOD_LANE_MIN_X) / (n - 1)) : 0;
  // The longest path takes the outermost lane, so no two paths cross.
  const sorted = [...a.modulations].sort(
    (x, y) => Math.abs(y.from - y.to) - Math.abs(x.from - x.to),
  );
  return sorted.map((m, i) => {
    const x = innerX - (n - 1 - i) * step;
    const yOut = rowCenters[m.from - 1] - LANE_IO_OFFSET;
    const yIn = rowCenters[m.to - 1] + LANE_IO_OFFSET;
    return {
      key: `${m.from}-${m.to}`,
      d: `M ${width} ${yOut} L ${x} ${yOut} L ${x} ${yIn} L ${width} ${yIn}`,
    };
  });
}

/** OP4's feedback loop, in the outermost lane. */
export function feedbackPath(rowCenters: number[], width: number): string {
  const y = rowCenters[FEEDBACK_OP - 1];
  const half = 7;
  const x = FEEDBACK_LANE_X;
  return `M ${width} ${y - half} L ${x} ${y - half} L ${x} ${y + half} L ${width} ${y + half}`;
}

/** The carriers' outputs in the right lane. */
export function carrierPaths(a: Algorithm, rowCenters: number[], width: number): LanePath[] {
  return a.carriers.map((op) => {
    const y = rowCenters[op - 1] - LANE_IO_OFFSET;
    return { key: `out-${op}`, d: `M 0 ${y} L ${width - 6} ${y}` };
  });
}
