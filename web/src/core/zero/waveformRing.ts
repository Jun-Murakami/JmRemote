// Slice history of the Zero series waveform display (ZeroLimit WaveformView): one input peak
// (linear amplitude) and one gain reduction (dB, 0 or more) per slice, the newest at the end.

export class WaveformRing {
  readonly length: number;
  private readonly peaks: Float32Array;
  private readonly grDbs: Float32Array;
  /** Index the next slice goes to = the oldest slice. */
  private head = 0;

  constructor(length: number) {
    this.length = Math.max(1, Math.floor(length));
    this.peaks = new Float32Array(this.length);
    this.grDbs = new Float32Array(this.length);
  }

  push(peak: number, grDb: number): void {
    this.peaks[this.head] = Number.isFinite(peak) ? Math.max(0, peak) : 0;
    this.grDbs[this.head] = Number.isFinite(grDb) ? Math.max(0, grDb) : 0;
    this.head = (this.head + 1) % this.length;
  }

  clear(): void {
    this.peaks.fill(0);
    this.grDbs.fill(0);
    this.head = 0;
  }

  /** Slice `i` counted from the oldest (0) to the newest (length - 1). */
  peakAt(i: number): number {
    return this.peaks[(this.head + i) % this.length];
  }

  grDbAt(i: number): number {
    return this.grDbs[(this.head + i) % this.length];
  }
}

/** Where a level frame carries its waveform slices (meterLayout.levelFields indices). */
export interface WaveformFields {
  /** Number of slices in this frame. */
  count: number;
  /** wfPeak0, wfPeak1, ... in order. */
  peaks: readonly number[];
  /** wfGr0, wfGr1, ... in order. */
  grDbs: readonly number[];
}

/** Appends the slices of one level frame to `ring`; returns how many there were. */
export function appendFrameSlices(
  ring: WaveformRing,
  levels: ArrayLike<number>,
  fields: WaveformFields,
): number {
  const announced = levels[fields.count];
  if (!Number.isFinite(announced)) return 0;
  const n = Math.max(0, Math.min(Math.floor(announced), fields.peaks.length, fields.grDbs.length));
  for (let i = 0; i < n; i++) ring.push(levels[fields.peaks[i]], levels[fields.grDbs[i]]);
  return n;
}
