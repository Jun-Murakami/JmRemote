// TestTone's parameters as the plugin defines them (plugin/src/PluginProcessor.cpp,
// createParameterLayout) and its number formats (webui/src/App.tsx).

import type { JsonObject, TestToneState } from '../../protocol/types';

export const FREQ_MIN = 20;
export const FREQ_MAX = 20000;
export const FREQ_DEFAULT = 1000;
export const LEVEL_MIN = -90;
export const LEVEL_MAX = 0;
export const LEVEL_DEFAULT = -18;
export const TONE_TYPES = ['Sine', 'Pink Noise'] as const;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** FREQUENCY: makeLogRange(20, 20000), so the normalized value is log(f / 20) / log(1000). */
export const FREQ = {
  toNorm: (hz: number) =>
    Math.log(clamp(hz, FREQ_MIN, FREQ_MAX) / FREQ_MIN) / Math.log(FREQ_MAX / FREQ_MIN),
  // Rounded to 0.01 Hz: the normalized value brings float error (999.9999… for 1 kHz).
  fromNorm: (n: number) =>
    Math.round(FREQ_MIN * (FREQ_MAX / FREQ_MIN) ** clamp(n, 0, 1) * 100) / 100,
};

/** DBFS: NormalisableRange(-90, 0, 0.1), linear. */
export const LEVEL = {
  toNorm: (db: number) => (clamp(db, LEVEL_MIN, LEVEL_MAX) - LEVEL_MIN) / (LEVEL_MAX - LEVEL_MIN),
  fromNorm: (n: number) =>
    Math.round((LEVEL_MIN + clamp(n, 0, 1) * (LEVEL_MAX - LEVEL_MIN)) * 10) / 10,
};

export interface Preset {
  value: number;
  label: string;
}

export const FREQ_PRESETS: readonly Preset[] = [
  { value: 20, label: '20' },
  { value: 40, label: '40' },
  { value: 50, label: '50' },
  { value: 60, label: '60' },
  { value: 100, label: '100' },
  { value: 440, label: '440' },
  { value: 1000, label: '1k' },
  { value: 2000, label: '2k' },
  { value: 10000, label: '10k' },
  { value: 20000, label: '20k' },
];

export const LEVEL_PRESETS: readonly Preset[] = [
  { value: -40, label: '-40' },
  { value: -24, label: '-24' },
  { value: -20, label: '-20' },
  { value: -18, label: '-18' },
  { value: -12, label: '-12' },
  { value: -6, label: '-6' },
  { value: -3, label: '-3' },
  { value: -1, label: '-1' },
  { value: -0.1, label: '-0.1' },
  { value: 0, label: '0' },
];

/** "1k" / "1.5k" / "20k" / "1000" / "440 Hz". */
export function parseFrequency(s: string): number | null {
  const cleaned = s.trim().toLowerCase().replace(/hz/g, '').trim();
  if (!cleaned) return null;
  const k = /^([\d.]+)\s*k$/.exec(cleaned);
  const n = Number.parseFloat(k ? k[1] : cleaned);
  if (!Number.isFinite(n)) return null;
  return k ? n * 1000 : n;
}

/** 1 kHz and up as "1k" / "1.5k" / "20k"; below that the Hz value (one decimal under 100). */
export function formatFrequency(hz: number): string {
  if (hz >= 1000) {
    const khz = hz / 1000;
    const text =
      khz % 1 === 0 ? khz.toFixed(0) : khz.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
    return `${text}k`;
  }
  return hz.toFixed(hz < 100 ? 1 : 0);
}

export function formatDbfs(db: number): string {
  return Math.abs(db - Math.round(db)) < 1e-6 ? db.toFixed(0) : db.toFixed(1);
}

export function parseNumber(s: string): number | null {
  const n = Number.parseFloat(s.trim().replace(/\s*db(fs)?\s*$/i, ''));
  return Number.isFinite(n) ? n : null;
}

/** A preset counts as selected within this distance (as the plugin's PresetSliderCombo). */
export function presetEpsilon(min: number, max: number): number {
  return Math.max((max - min) * 0.0005, 1e-3);
}

/**
 * TestTone's product state out of `instance.snapshot.state` (TestToneState). A missing or
 * malformed value means stereo, the plugin's default bus.
 */
export function readTestToneState(state: JsonObject | null | undefined): TestToneState {
  const n = state?.numChannels;
  return { numChannels: n === 1 ? 1 : 2 };
}
