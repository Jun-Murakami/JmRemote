// Meter scales of the Zero series (VUMeter.tsx in each plugin's webui): a dB range drawn with a
// power curve so that `midDb` sits at half height. MixCompare uses -60..0 dB with -24 dB in the
// middle; ZeroComp / ZeroLimit level bars use -30..0 dB with -15 dB (a linear scale).

export interface MeterScale {
  /** Bottom of the bar (shown as "-∞" in read-outs). */
  minDb: number;
  /** Top of the bar. */
  maxDb: number;
  /** The value drawn at half height. */
  midDb: number;
}

function exponentOf(scale: MeterScale): number {
  const linearAtMid = (scale.midDb - scale.minDb) / (scale.maxDb - scale.minDb);
  return Math.log(0.5) / Math.log(Math.max(1e-6, linearAtMid));
}

/** dB → 0..1 (0 = bottom, 1 = top) on the scale's curve. */
export function meterUnit(scale: MeterScale, db: number): number {
  const clamped = Math.max(scale.minDb, Math.min(scale.maxDb, db));
  const linear = (clamped - scale.minDb) / (scale.maxDb - scale.minDb);
  return linear ** exponentOf(scale);
}

/** Linear gain (as in FrameType 1 level fields) → dB, floored at `floorDb`. */
export function gainToDb(gain: number, floorDb: number): number {
  if (!Number.isFinite(gain) || gain <= 0) return floorDb;
  return Math.max(floorDb, 20 * Math.log10(gain));
}

/** Read-out text: "-∞" at or below the floor, otherwise one decimal. */
export function formatMeterDb(db: number, floorDb: number): string {
  return !Number.isFinite(db) || db <= floorDb ? '-∞' : db.toFixed(1);
}
