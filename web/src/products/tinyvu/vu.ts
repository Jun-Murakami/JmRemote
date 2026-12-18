// VU needle math of TinyVU (plugin webui/src/components/VUMeter.tsx, from vu-meter-react), shared
// by the phone view and its tests. The plugin sends short-window RMS in dBFS (rmsDbL / rmsDbR);
// the ballistics run here, at the phone's frame rate, exactly as in the plugin window.

/** Needle angle at rest and at full scale (degrees from vertical). */
export const VU_MIN_ANGLE = -25;
export const VU_MAX_ANGLE = 25;
/** The peak lamp lights while the needle is at or beyond this angle (+2 VU and up). */
export const VU_CLIP_ANGLE = 23;
/** Below this the plugin reports silence. */
export const SILENCE_DB = -120;

/**
 * Critically damped second-order needle (IEC 60268-17 style), updated with the closed-form step
 * response so a long frame gap cannot overshoot: x(t) = target + (A + B·t)·e^(−ω·t).
 * Attack and release share T99 = 0.35 s (99 % of a step), as in the plugin.
 */
export class VuBallistics {
  static readonly T99_SECONDS = 0.35;
  static readonly OMEGA = 6.638 / VuBallistics.T99_SECONDS;
  private level = 0;
  private velocity = 0;

  /** Advances by `deltaTime` seconds towards `input` (0..1) and returns the needle position. */
  process(input: number, deltaTime: number): number {
    const dt = Math.max(0, deltaTime);
    if (dt <= 0) return this.level;
    const omega = VuBallistics.OMEGA;
    const decay = Math.exp(-omega * dt);
    const a = this.level - input;
    const b = this.velocity + omega * a;
    this.level = input + (a + b * dt) * decay;
    this.velocity = (b * (1 - omega * dt) - omega * a) * decay;
    return this.level;
  }
}

/** Piecewise-linear scale of the dial (VU value → degrees), measured from a real meter. */
export function vuValueToAngle(vu: number): number {
  if (vu <= -20) return -23;
  if (vu <= -10) return -23 + ((vu + 20) / 10) * 7;
  if (vu <= -7) return -16 + ((vu + 10) / 3) * 4;
  if (vu <= -5) return -12 + ((vu + 7) / 2) * 4;
  if (vu <= -3) return -8 + ((vu + 5) / 2) * 5;
  if (vu <= -2) return -3 + (vu + 3) * 3;
  if (vu <= -1) return (vu + 2) * 3.5;
  if (vu <= 0) return 3.5 + (vu + 1) * 4.5;
  if (vu <= 1) return 8 + vu * 5;
  if (vu <= 2) return 13 + (vu - 1) * 5;
  if (vu <= 3) return 18 + (vu - 2) * 7;
  return 25;
}

/**
 * Where the needle heads for an RMS level in dBFS with 0 VU at `referenceDb` dBFS. A missing or
 * silent level rests the needle at the left stop.
 */
export function targetAngle(dbFs: number | null, referenceDb: number): number {
  if (dbFs == null || !Number.isFinite(dbFs) || dbFs <= SILENCE_DB) return VU_MIN_ANGLE;
  const vu = dbFs - referenceDb;
  if (vu <= -20) return VU_MIN_ANGLE;
  if (vu >= 3) return VU_MAX_ANGLE;
  return vuValueToAngle(vu);
}

/** 0..1 position of an angle on the dial (the ballistics work on this). */
export function angleToPosition(angle: number): number {
  return (angle - VU_MIN_ANGLE) / (VU_MAX_ANGLE - VU_MIN_ANGLE);
}

export function positionToAngle(position: number): number {
  return position * (VU_MAX_ANGLE - VU_MIN_ANGLE) + VU_MIN_ANGLE;
}

/**
 * Brightness of the peak lamp: fully on for `holdMs` after the needle last reached the clip
 * angle, then fading out over `fadeMs` (the plugin's 1 s hold and 5 s fade).
 */
export function peakLampIntensity(
  msSinceClip: number | null,
  holdMs = 1000,
  fadeMs = 5000,
): number {
  if (msSinceClip == null) return 0;
  if (msSinceClip <= holdMs) return 1;
  return Math.max(0, 1 - (msSinceClip - holdMs) / fadeMs);
}
