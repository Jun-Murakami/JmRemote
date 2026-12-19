// Demo Mode parameters for the Synth-80 editor: every id the plugin exposes (params.ts), with
// ranges and readouts that look like the plugin's (the curves are simplified: exponential where
// the plugin's are frequency- or time-like). The effect rack is Synth-80 FX's demo rack.
import type { ParamDescriptor } from '../../protocol/types';
import { DEMO_TYPES, formatDisplayText as formatFxText, slotParams } from '../synth80fx/demo';
import {
  ASSIGN_MODE_LABELS,
  BEND_MODE_LABELS,
  HOLD_MODE_LABELS,
  LFO_WAVES,
  LFO2_MODE_LABELS,
  MOD_MODE_LABELS,
  OCTAVE_SHIFT_LABELS,
  ON_OFF_LABELS,
  OVERSAMPLING_LABELS,
  POLARITY_LABELS,
  POLYPHONY_LABELS,
  PWM_SOURCE_LABELS,
  STEREO_MODE_LABELS,
  SYNC_LABELS,
  VCF_ENV_LABELS,
  VCO_KEY_FOLLOW_LABELS,
  VCO_RANGE_SEMI_STEPS,
  VCO1_RANGES,
  VCO1_WAVES,
  VCO2_RANGES,
  VCO2_WAVES,
} from './editor/labels';
import { type GLOBAL, type SECTION, slotId, type TONE } from './params';

type Spec =
  | {
      kind: 'float';
      name: string;
      min: number;
      max: number;
      def: number;
      unit?: string;
      dec?: number;
      exp?: boolean;
    }
  | { kind: 'enum'; name: string; labels: readonly string[]; def: number };

const f = (
  name: string,
  min: number,
  max: number,
  def: number,
  unit = '',
  dec = 2,
  exp = false,
): Spec => ({ kind: 'float', name, min, max, def, unit, dec, exp });
const e = (name: string, labels: readonly string[], def: number): Spec => ({
  kind: 'enum',
  name,
  labels,
  def,
});

const OFF_ON = ['Off', 'On'] as const;
const SYNC_DIVS = [
  '8/1',
  '4/1',
  '2/1',
  '1/1',
  '1/2.',
  '1/2',
  '1/4.',
  '1/2T',
  '1/4',
  '1/8.',
  '1/4T',
  '1/8',
  '1/16.',
  '1/8T',
  '1/16',
  '1/32.',
  '1/16T',
  '1/32',
  '1/64.',
  '1/32T',
  '1/64',
  '1/64T',
];
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const RANGE_SEMIS = Array.from(
  { length: VCO_RANGE_SEMI_STEPS },
  (_, i) => `${VCO1_RANGES[Math.min(Math.floor(i / 12), 4)]}${NOTES[i % 12]}`,
);

const TONE_SPECS: Record<keyof typeof TONE, Spec> = {
  VCO_KEY_FOLLOW: f('VCO Key Follow', 0, 1, 1),
  VCO_KEY_FOLLOW_SEL: e('VCO Key Follow Sel', VCO_KEY_FOLLOW_LABELS, 1),
  VCO1_MOD_MODE: e('VCO1 Mod', MOD_MODE_LABELS, 1),
  VCO1_RANGE: e('VCO1 Range', VCO1_RANGES, 2),
  VCO1_WAVE: e('VCO1 Wave', VCO1_WAVES, 1),
  VCO2_MOD_MODE: e('VCO2 Mod', MOD_MODE_LABELS, 1),
  VCO2_RANGE: e('VCO2 Range', VCO2_RANGES, 3),
  VCO2_WAVE: e('VCO2 Wave', VCO2_WAVES, 2),
  VCO2_FINE_TUNE: f('VCO2 Fine', -50, 50, 0.56, 'cents', 1),
  VCO_MIX: f('VCO Mix', 0, 1, 0.5),
  HPF_CUTOFF: f('HPF Cutoff', 20, 1300, 0.08, 'Hz', 0, true),
  VCF_CUTOFF: f('VCF Cutoff', 5, 20000, 0.78, 'Hz', 0, true),
  VCF_RESONANCE: f('VCF Resonance', 0, 1, 0.1),
  VCF_ENV_SELECT: e('VCF Env', VCF_ENV_LABELS, 0),
  VCF_ENV_POLARITY: e('VCF Env Polarity', POLARITY_LABELS, 0),
  VCF_ENV_AMOUNT: f('VCF Env Amount', 0, 1, 0.42),
  VCF_LFO_AMOUNT: f('VCF LFO Amount', 0, 1, 0),
  VCF_KEY_FOLLOW: f('VCF Key Follow', 0, 1, 0.5),
  VCA_LEVEL: f('VCA Level', 0, 1, 0.8),
  VCA_LFO_AMOUNT: f('VCA LFO Amount', 0, 1, 0),
  ENV1_ATTACK: f('Env1 Attack', 1, 5000, 0.18, 'ms', 1, true),
  ENV1_DECAY: f('Env1 Decay', 1, 20000, 0.52, 'ms', 1, true),
  ENV1_SUSTAIN: f('Env1 Sustain', 0, 1, 0.6),
  ENV1_RELEASE: f('Env1 Release', 1, 20000, 0.48, 'ms', 1, true),
  ENV1_KEY_FOLLOW: f('Env1 Key Follow', 0, 1, 0),
  ENV1_DYNAMICS_ON: e('Env1 Dynamics', ON_OFF_LABELS, 1),
  ENV2_ATTACK: f('Env2 Attack', 1, 5000, 0.12, 'ms', 1, true),
  ENV2_DECAY: f('Env2 Decay', 1, 20000, 0.45, 'ms', 1, true),
  ENV2_SUSTAIN: f('Env2 Sustain', 0, 1, 0.7),
  ENV2_RELEASE: f('Env2 Release', 1, 20000, 0.42, 'ms', 1, true),
  ENV2_KEY_FOLLOW: f('Env2 Key Follow', 0, 1, 0),
  ENV2_DYNAMICS_ON: e('Env2 Dynamics', ON_OFF_LABELS, 1),
  LFO1_RATE: f('LFO1 Rate', 0.1, 30, 0.6, 'Hz', 2, true),
  LFO1_WAVE: e('LFO1 Wave', LFO_WAVES, 0),
  LFO1_DELAY: f('LFO1 Delay', 0, 3000, 0, 'ms', 0),
  VCO_MOD_LFO_AMOUNT: f('VCO Mod LFO', 0, 61, 0.05, 'st'),
  VCO_MOD_ENV1_AMOUNT: f('VCO Mod Env1', 0, 24.06, 0, 'st'),
  PULSE_WIDTH: f('Pulse Width', 50, 95, 0, '%', 1),
  PWM_AMOUNT: f('PWM Amount', 0, 1, 0.3),
  PWM_SOURCE: e('PWM Source', PWM_SOURCE_LABELS, 1),
  PWM_POLARITY: e('PWM Polarity', POLARITY_LABELS, 0),
  XMOD_MANUAL: f('XMod Manual', 0, 1, 0),
  XMOD_ENV1_AMOUNT: f('XMod Env1', 0, 1, 0),
  XMOD_POLARITY: e('XMod Polarity', POLARITY_LABELS, 0),
  VCO_SYNC: e('VCO Sync', SYNC_LABELS, 0),
  DYNAMICS_TIME: f('Dynamics Time', 0, 1, 0),
  DYNAMICS_LEVEL: f('Dynamics Level', 0, 1, 0.7),
  EG_RESET: e('EG Reset', ON_OFF_LABELS, 0),
  LFO1_SYNC_ON: e('LFO1 Sync', OFF_ON, 0),
  LFO1_SYNC_DIV: e('LFO1 Sync Div', SYNC_DIVS, 11),
  VCO1_RANGE_KNOB: e('VCO1 Range Knob', OFF_ON, 0),
  VCO1_RANGE_SEMI: e('VCO1 Range Semi', RANGE_SEMIS, 24),
  VCO2_RANGE_KNOB: e('VCO2 Range Knob', OFF_ON, 0),
  VCO2_RANGE_SEMI: e('VCO2 Range Semi', RANGE_SEMIS, 24),
};

const SECTION_SPECS: Record<keyof typeof SECTION, Spec> = {
  OCTAVE_SHIFT: e('Octave Shift', OCTAVE_SHIFT_LABELS, 2),
  ASSIGN_MODE: e('Assign Mode', ASSIGN_MODE_LABELS, 3),
  UNISON_DETUNE: f('Unison Detune', 0, 1, 0),
  HOLD_MODE: e('Hold', HOLD_MODE_LABELS, 0),
  PORTAMENTO_TIME: f('Portamento', 0, 3000, 0, 'ms', 0),
  BEND_RANGE: f('Bend Range', 0, 12.5, 0.16, 'st', 1),
  VCO1_BEND_MODE: e('VCO1 Bend', BEND_MODE_LABELS, 1),
  VCO2_BEND_MODE: e('VCO2 Bend', BEND_MODE_LABELS, 1),
  AFTERTOUCH_SENS: f('AT Sens', 0, 1, 0),
  LFO2_RATE: f('LFO2 Rate', 0.016, 16, 0.7, 'Hz', 2, true),
  LFO2_MODE: e('AT Mode', LFO2_MODE_LABELS, 0),
  LFO2_SYNC_ON: e('LFO2 Sync', OFF_ON, 0),
  LFO2_SYNC_DIV: e('LFO2 Sync Div', SYNC_DIVS, 11),
};

const GLOBAL_SPECS: Record<keyof typeof GLOBAL, Spec> = {
  MASTER_VOLUME: f('Master', -30, 0, 0.6, 'dB', 1),
  MASTER_TUNE: f('Tune', -50, 50, 0.5, 'cents', 1),
  MASTER_DYN_SENS: f('Dynamics Sens', 0, 1, 1),
  STEREO_MODE: e('Stereo', STEREO_MODE_LABELS, 0),
  KEY_MODE: e('Key Mode', ['Whole', 'Split-2', 'Split-1', 'Dual'], 3),
  SPLIT_POINT: f('Split Point', 21, 108, 0.45, '', 0),
  BALANCE: f('Balance', 0, 1, 0.5),
  OVERSAMPLING: e('Oversampling', OVERSAMPLING_LABELS, 1),
  POLYPHONY: e('Polyphony', POLYPHONY_LABELS, 0),
  PATCH_VOLUME: f('Patch Volume', -12, 12, 0.5, 'dB', 1),
  FX_MASTER_BYPASS: e('FX Master Bypass', OFF_ON, 0),
  EFFECT_LOCK: e('Effect Lock', OFF_ON, 0),
};

const SPECS = new Map<string, Spec>();
for (const slot of ['upper', 'lower'] as const) {
  for (const [name, spec] of Object.entries(TONE_SPECS)) {
    SPECS.set(slotId(slot, name as keyof typeof TONE), spec);
  }
  for (const [name, spec] of Object.entries(SECTION_SPECS)) {
    SPECS.set(slotId(slot, name as keyof typeof SECTION), spec);
  }
}
for (const [name, spec] of Object.entries(GLOBAL_SPECS)) SPECS.set(name, spec);

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

function realOf(spec: Extract<Spec, { kind: 'float' }>, norm: number): number {
  const n = clamp01(norm);
  if (spec.exp && spec.min > 0) return spec.min * (spec.max / spec.min) ** n;
  return spec.min + (spec.max - spec.min) * n;
}

/** The readout as the plugin's panel writes it ("4.0k Hz", "440.1 ms", "0.70", "Whole"). */
export function formatEditorText(id: string, norm: number): string {
  const spec = SPECS.get(id);
  if (!spec) return formatFxText(id, norm);
  if (spec.kind === 'enum') {
    const n = spec.labels.length;
    return spec.labels[Math.round(clamp01(norm) * (n - 1))] ?? '';
  }
  const real = realOf(spec, norm);
  const dec = spec.dec ?? 2;
  let value: string;
  if (spec.unit === 'Hz' && real >= 1000) value = `${(real / 1000).toFixed(dec === 0 ? 1 : dec)}k`;
  else value = real.toFixed(Math.abs(real) >= 10000 ? 0 : dec);
  return spec.unit ? `${value} ${spec.unit}` : value;
}

function descriptor(id: string, spec: Spec): ParamDescriptor {
  if (spec.kind === 'enum') {
    const n = spec.labels.length;
    const value = n > 1 ? spec.def / (n - 1) : 0;
    return {
      id,
      name: spec.name,
      kind: 'enum',
      defaultNorm: value,
      value,
      labels: [...spec.labels],
      displayText: spec.labels[spec.def],
    };
  }
  return {
    id,
    name: spec.name,
    kind: 'float',
    minReal: spec.min,
    maxReal: spec.max,
    defaultNorm: spec.def,
    value: spec.def,
    unit: spec.unit,
    displayText: formatEditorText(id, spec.def),
  };
}

/** Every editor parameter, in the plugin's order, plus the effect rack. */
export function editorDemoParams(): ParamDescriptor[] {
  const params: ParamDescriptor[] = [];
  for (const [id, spec] of SPECS) params.push(descriptor(id, spec));
  // A sound that differs between the tones, so the UPPER / LOWER tabs show it.
  for (const p of params) {
    if (p.id === 'LOWER_VCF_CUTOFF') p.value = 0.55;
    if (p.id === 'LOWER_VCO1_WAVE') p.value = 3 / 3;
    if (p.id === 'LOWER_ENV2_ATTACK') p.value = 0.62;
    if (p.id.startsWith('LOWER_')) p.displayText = formatEditorText(p.id, p.value);
  }
  for (let s = 0; s < 5; s++) params.push(...slotParams(s));
  return params;
}

export { DEMO_TYPES as DEMO_FX_TYPES };
