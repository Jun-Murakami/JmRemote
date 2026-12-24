// Value curves of MixCompare's plugin UI (webui/src/components), so the phone moves and reads the
// same way. Parameter ranges come from the descriptors when present; the defaults are the
// plugin's (PluginProcessor::createParameterLayout).

import type { FaderMark, SliderMark } from '../../core';
import type { ParamDescriptor } from '../../protocol/types';

// ---- Gain faders (HOST_GAIN / PLAYLIST_GAIN, -120..0 dB, linear in the normalized value) ----

export const GAIN_MIN_DB = -120;
const FADER_EXP_K = 3.064; // half travel = -15 dB, as GainFader.tsx (Cubase-like)
const FADER_DENOM = Math.exp(FADER_EXP_K) - 1;
/** The last 0.5 % of the travel snaps to -∞ (GainFader's SLIDER_ZERO_SNAP_PCT). */
export const GAIN_SNAP_POS = 0.005;

export function faderPosToDb(pos: number): number {
  if (pos <= 0) return GAIN_MIN_DB;
  if (pos >= 1) return 0;
  const amplitude = Math.min(1, Math.max(0, (Math.exp(FADER_EXP_K * pos) - 1) / FADER_DENOM));
  return Math.max(GAIN_MIN_DB, Math.min(0, 20 * Math.log10(amplitude)));
}

export function dbToFaderPos(db: number): number {
  if (!Number.isFinite(db) || db <= GAIN_MIN_DB) return 0;
  if (db >= 0) return 1;
  const t = Math.log(Math.max(1 + 10 ** (db / 20) * FADER_DENOM, 1e-12)) / FADER_EXP_K;
  return Math.min(1, Math.max(0, t));
}

export const GAIN_MARKS: readonly FaderMark[] = [
  { pos: 0, label: '-oo' },
  { pos: dbToFaderPos(-30), label: '-30' },
  { pos: dbToFaderPos(-24), label: '-24' },
  { pos: dbToFaderPos(-18), label: '-18' },
  { pos: dbToFaderPos(-12), label: '-12' },
  { pos: dbToFaderPos(-6), label: '-6' },
  { pos: 1, label: '0' },
];

function range(param: ParamDescriptor | undefined, min: number, max: number) {
  const lo = param?.minReal ?? min;
  const hi = param?.maxReal ?? max;
  return hi > lo ? { lo, hi } : { lo: min, hi: max };
}

export function gainDbFromNorm(norm: number, param: ParamDescriptor | undefined): number {
  const { lo, hi } = range(param, GAIN_MIN_DB, 0);
  return lo + Math.min(1, Math.max(0, norm)) * (hi - lo);
}

export function gainNormFromDb(db: number, param: ParamDescriptor | undefined): number {
  const { lo, hi } = range(param, GAIN_MIN_DB, 0);
  return Math.min(1, Math.max(0, (db - lo) / (hi - lo)));
}

export function formatGainDb(db: number): string {
  return db <= GAIN_MIN_DB ? '-∞' : db.toFixed(1);
}

/** "-6", "-6.5", "-inf", "-∞" or empty → dB; anything else → null. */
export function parseGainDb(text: string): number | null {
  const t = text.trim().toLowerCase().replace(/db$/, '').trim();
  if (t === '' || t === '-∞' || t === '-inf' || t === '-oo') return GAIN_MIN_DB;
  const v = Number.parseFloat(t);
  return Number.isFinite(v) ? Math.max(GAIN_MIN_DB, Math.min(0, v)) : null;
}

// ---- Low pass filter (LPF_FREQ, 20 Hz..20 kHz, linear in the normalized value) ----

const LPF_MIN = 20;
const LPF_MID = 500; // centre of the slider, as Controls.tsx
const LPF_MAX = 20000;

/** Slider place (0..1, log with 500 Hz in the middle) → Hz. */
export function lpfSliderToFreq(pos: number): number {
  const p = Math.min(1, Math.max(0, pos));
  const lo = Math.log(LPF_MIN);
  const mid = Math.log(LPF_MID);
  const hi = Math.log(LPF_MAX);
  return p <= 0.5 ? Math.exp(lo + p * 2 * (mid - lo)) : Math.exp(mid + (p - 0.5) * 2 * (hi - mid));
}

export function lpfFreqToSlider(freq: number): number {
  const f = Math.min(LPF_MAX, Math.max(LPF_MIN, freq));
  const lo = Math.log(LPF_MIN);
  const mid = Math.log(LPF_MID);
  const hi = Math.log(LPF_MAX);
  const lf = Math.log(f);
  return f <= LPF_MID ? (0.5 * (lf - lo)) / (mid - lo) : 0.5 + (0.5 * (lf - mid)) / (hi - mid);
}

export const LPF_MARKS: readonly SliderMark[] = [
  { pos: 0, label: '20Hz' },
  { pos: lpfFreqToSlider(100), label: '100' },
  { pos: 0.5, label: '500' },
  { pos: lpfFreqToSlider(2000), label: '2k' },
  { pos: lpfFreqToSlider(10000), label: '10k' },
  { pos: 1, label: '20k' },
];

export function lpfFreqFromNorm(norm: number, param: ParamDescriptor | undefined): number {
  const { lo, hi } = range(param, LPF_MIN, LPF_MAX);
  return lo + Math.min(1, Math.max(0, norm)) * (hi - lo);
}

export function lpfNormFromFreq(freq: number, param: ParamDescriptor | undefined): number {
  const { lo, hi } = range(param, LPF_MIN, LPF_MAX);
  return Math.min(1, Math.max(0, (freq - lo) / (hi - lo)));
}

/**
 * "20.0k" from 1 kHz up, whole Hz below (Controls.tsx formatFreqDisplay). The value comes from a
 * normalized 32-bit float, so 120 Hz arrives as 119.99999: allow for that before cutting.
 */
export function formatLpfFreq(freq: number): string {
  const f = freq + 0.01;
  if (f >= 1000) return `${(Math.floor(f / 100) / 10).toFixed(1)}k`;
  return Math.floor(f).toString();
}

/** "2k", "2.5khz", "800hz", "800" → Hz; anything else → null. */
export function parseLpfFreq(text: string): number | null {
  let t = text.trim().toLowerCase();
  let scale = 1;
  if (t.endsWith('khz') || t.endsWith('k')) {
    t = t.replace(/khz?$/, '');
    scale = 1000;
  } else if (t.endsWith('hz')) {
    t = t.replace(/hz$/, '');
  }
  const v = Number.parseFloat(t);
  return Number.isFinite(v) ? Math.min(LPF_MAX, Math.max(LPF_MIN, v * scale)) : null;
}

// ---- Time ----

/** mm:ss with two-digit minutes (Transport.tsx). */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(s / 60);
  const secs = Math.floor(s % 60);
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

/** m:ss (PlaylistItem.tsx durations). */
export function formatDuration(seconds: number): string {
  const s = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  return `${Math.floor(s / 60)}:${Math.floor(s % 60)
    .toString()
    .padStart(2, '0')}`;
}
