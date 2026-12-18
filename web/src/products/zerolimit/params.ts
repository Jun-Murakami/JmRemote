// ZeroLimit's parameter curves (PluginProcessor::createParameterLayout) and the Threshold / Output
// Link rule of its plugin window (App.tsx), kept free of React for the tests.

import type { FaderMark, SliderMark } from '../../core';

/** THRESHOLD and OUTPUT_GAIN: -30..0 dB, linear. */
export const GAIN_MIN_DB = -30;
export const GAIN_MAX_DB = 0;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function gainDbFromNorm(norm: number): number {
  return GAIN_MIN_DB + clamp(Number.isFinite(norm) ? norm : 1, 0, 1) * (GAIN_MAX_DB - GAIN_MIN_DB);
}

export function gainNormFromDb(db: number): number {
  return (clamp(db, GAIN_MIN_DB, GAIN_MAX_DB) - GAIN_MIN_DB) / (GAIN_MAX_DB - GAIN_MIN_DB);
}

export function clampGainDb(db: number): number {
  return clamp(db, GAIN_MIN_DB, GAIN_MAX_DB);
}

/** The fader marks of ParameterFader: 0, -3, -6, -9, -12, -18, -24, -30. */
export const GAIN_MARKS: readonly FaderMark[] = [0, -3, -6, -9, -12, -18, -24, -30].map((db) => ({
  pos: gainNormFromDb(db),
  label: String(db),
}));

export function formatGainDb(db: number): string {
  return clampGainDb(db).toFixed(1);
}

/**
 * A typed fader value. The range is all at or below 0 dB, so a positive number counts as negative
 * ("6" → -6): phone number pads often have no minus key.
 */
export function parseGainDb(text: string): number | null {
  const cleaned = text.trim().replace(/[^0-9eE+\-.]/g, '');
  if (cleaned === '' || cleaned === '-' || cleaned === '+') return null;
  const n = Number.parseFloat(cleaned);
  if (!Number.isFinite(n)) return null;
  return clampGainDb(n > 0 ? -n : n);
}

/** RELEASE_MS: 0.01..1000 ms on a log scale (the parameter's own normalisation). */
export const RELEASE_MIN_MS = 0.01;
export const RELEASE_MAX_MS = 1000;
const RELEASE_DECADES = Math.log10(RELEASE_MAX_MS / RELEASE_MIN_MS);

export function releaseMsFromNorm(norm: number): number {
  return RELEASE_MIN_MS * 10 ** (clamp(Number.isFinite(norm) ? norm : 0, 0, 1) * RELEASE_DECADES);
}

export function releaseNormFromMs(ms: number): number {
  const v = clamp(ms, RELEASE_MIN_MS, RELEASE_MAX_MS);
  return Math.log10(v / RELEASE_MIN_MS) / RELEASE_DECADES;
}

/** As the plugin: 0.010, 1.00, 12.5, 250. */
export function formatReleaseMs(ms: number): string {
  if (ms < 0.1) return ms.toFixed(3);
  if (ms < 10) return ms.toFixed(2);
  if (ms < 100) return ms.toFixed(1);
  return String(Math.round(ms));
}

export function parseReleaseMs(text: string): number | null {
  const n = Number.parseFloat(text.trim().replace(/[^0-9eE+\-.]/g, ''));
  if (!Number.isFinite(n) || n <= 0) return null;
  return clamp(n, RELEASE_MIN_MS, RELEASE_MAX_MS);
}

/** The release slider marks: one per decade, as in the plugin. */
export const RELEASE_MARKS: readonly SliderMark[] = ['0.01', '0.1', '1', '10', '100', '1000'].map(
  (label, i) => ({ pos: i / 5, label }),
);

/**
 * Link (App.tsx): while LINK is on, moving one fader moves the other by the same amount, keeping
 * the offset Output - Threshold the two had when the gesture started. A fader at the end of its
 * range stops there; the other one keeps moving.
 */
export function linkedOutputDb(thresholdDb: number, offsetDb: number): number {
  return clampGainDb(thresholdDb + offsetDb);
}

export function linkedThresholdDb(outputDb: number, offsetDb: number): number {
  return clampGainDb(outputDb - offsetDb);
}
