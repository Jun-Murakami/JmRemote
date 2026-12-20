// Synth81Z's parameter ids on the phone. They are the plugin's IParams in its own order: the
// TX81Z voice (Tx81zParamTable.h: the operator block for OP1..OP4, then the voice block, each
// key upper-cased), then the global / effect parameters. The effect rack uses the same ids as
// Synth-80 (SLOTn_*, FX_MASTER_BYPASS, PATCH_VOLUME, MASTER_VOLUME, EFFECT_LOCK) so the LCD
// parts are shared. Synth81Z's tests/remote-synth81z-param-ids.txt must list exactly these.

export type PanelOp = 1 | 2 | 3 | 4;
export const PANEL_OPS: readonly PanelOp[] = [1, 2, 3, 4];

/** Per-operator parameters (Tx81zParamTable.h kOpParams, in order). */
export const OP = {
  OPERATOR_ENABLE: 'OPERATOR_ENABLE',
  WAVEFORM: 'WAVEFORM',
  FIXED_FREQUENCY: 'FIXED_FREQUENCY',
  FIXED_FREQUENCY_RANGE: 'FIXED_FREQUENCY_RANGE',
  FREQUENCY: 'FREQUENCY',
  FREQUENCY_FINE: 'FREQUENCY_FINE',
  DETUNE: 'DETUNE',
  OUTPUT_LEVEL: 'OUTPUT_LEVEL',
  KEY_VELOCITY_SENSITIVITY: 'KEY_VELOCITY_SENSITIVITY',
  ATTACK_RATE: 'ATTACK_RATE',
  DECAY1_RATE: 'DECAY1_RATE',
  DECAY1_LEVEL: 'DECAY1_LEVEL',
  DECAY2_RATE: 'DECAY2_RATE',
  RELEASE_RATE: 'RELEASE_RATE',
  EG_SHIFT: 'EG_SHIFT',
  RATE_SCALING: 'RATE_SCALING',
  LEVEL_SCALING: 'LEVEL_SCALING',
  EG_BIAS_SENSITIVITY: 'EG_BIAS_SENSITIVITY',
  AMPLITUDE_MOD_ENABLE: 'AMPLITUDE_MOD_ENABLE',
} as const;

/** Voice parameters (Tx81zParamTable.h kVoiceParams, in order). */
export const VOICE = {
  ALGORITHM: 'ALGORITHM',
  FEEDBACK: 'FEEDBACK',
  LFO_WAVE: 'LFO_WAVE',
  LFO_SYNC: 'LFO_SYNC',
  LFO_SPEED: 'LFO_SPEED',
  LFO_DELAY: 'LFO_DELAY',
  LFO_PITCH_MOD_DEPTH: 'LFO_PITCH_MOD_DEPTH',
  PITCH_MOD_SENSITIVITY: 'PITCH_MOD_SENSITIVITY',
  LFO_AMP_MOD_DEPTH: 'LFO_AMP_MOD_DEPTH',
  AMP_MOD_SENSITIVITY: 'AMP_MOD_SENSITIVITY',
  MOD_WHEEL_PITCH: 'MOD_WHEEL_PITCH',
  MOD_WHEEL_AMPLITUDE: 'MOD_WHEEL_AMPLITUDE',
  FOOT_PITCH: 'FOOT_PITCH',
  FOOT_AMPLITUDE: 'FOOT_AMPLITUDE',
  BREATH_PITCH: 'BREATH_PITCH',
  BREATH_AMPLITUDE: 'BREATH_AMPLITUDE',
  BREATH_PITCH_BIAS: 'BREATH_PITCH_BIAS',
  BREATH_EG_BIAS: 'BREATH_EG_BIAS',
  POLY_MONO: 'POLY_MONO',
  PORTAMENTO_MODE: 'PORTAMENTO_MODE',
  PORTAMENTO_TIME: 'PORTAMENTO_TIME',
  PORTAMENTO_FOOT_SWITCH: 'PORTAMENTO_FOOT_SWITCH',
  SUSTAIN: 'SUSTAIN',
  PITCH_BEND_RANGE: 'PITCH_BEND_RANGE',
  TRANSPOSE: 'TRANSPOSE',
  REVERB_RATE: 'REVERB_RATE',
  CHORUS: 'CHORUS',
  FOOT_VOLUME: 'FOOT_VOLUME',
} as const;

/** The global parameters after the voice block (ParameterIDs.h), Synth-80's names where shared. */
export const GLOBAL = {
  MASTER_VOLUME: 'MASTER_VOLUME',
  MASTER_TUNE: 'MASTER_TUNE',
  PATCH_VOLUME: 'PATCH_VOLUME',
  EFFECT_LOCK: 'EFFECT_LOCK',
  OUTPUT_STAGE: 'OUTPUT_STAGE',
  POLYPHONY: 'POLYPHONY',
  FX_MASTER_BYPASS: 'FX_MASTER_BYPASS',
} as const;

export type OpParam = keyof typeof OP;
export type VoiceParam = keyof typeof VOICE;

/** A parameter's hardware range (Tx81zParamTable.h): the integer the TX81Z stores. */
export interface RawRange {
  min: number;
  max: number;
}

const r = (min: number, max: number): RawRange => ({ min, max });

export const OP_RANGES: Record<OpParam, RawRange> = {
  OPERATOR_ENABLE: r(0, 1),
  WAVEFORM: r(0, 7),
  FIXED_FREQUENCY: r(0, 1),
  FIXED_FREQUENCY_RANGE: r(0, 7),
  FREQUENCY: r(0, 63),
  FREQUENCY_FINE: r(0, 15),
  DETUNE: r(0, 6),
  OUTPUT_LEVEL: r(0, 99),
  KEY_VELOCITY_SENSITIVITY: r(0, 7),
  ATTACK_RATE: r(0, 31),
  DECAY1_RATE: r(0, 31),
  DECAY1_LEVEL: r(0, 15),
  DECAY2_RATE: r(0, 31),
  RELEASE_RATE: r(1, 15),
  EG_SHIFT: r(0, 3),
  RATE_SCALING: r(0, 3),
  LEVEL_SCALING: r(0, 99),
  EG_BIAS_SENSITIVITY: r(0, 7),
  AMPLITUDE_MOD_ENABLE: r(0, 1),
};

export const VOICE_RANGES: Record<VoiceParam, RawRange> = {
  ALGORITHM: r(0, 7),
  FEEDBACK: r(0, 7),
  LFO_WAVE: r(0, 3),
  LFO_SYNC: r(0, 1),
  LFO_SPEED: r(0, 99),
  LFO_DELAY: r(0, 99),
  LFO_PITCH_MOD_DEPTH: r(0, 99),
  PITCH_MOD_SENSITIVITY: r(0, 7),
  LFO_AMP_MOD_DEPTH: r(0, 99),
  AMP_MOD_SENSITIVITY: r(0, 3),
  MOD_WHEEL_PITCH: r(0, 99),
  MOD_WHEEL_AMPLITUDE: r(0, 99),
  FOOT_PITCH: r(0, 99),
  FOOT_AMPLITUDE: r(0, 99),
  BREATH_PITCH: r(0, 99),
  BREATH_AMPLITUDE: r(0, 99),
  BREATH_PITCH_BIAS: r(0, 99),
  BREATH_EG_BIAS: r(0, 99),
  POLY_MONO: r(0, 1),
  PORTAMENTO_MODE: r(0, 1),
  PORTAMENTO_TIME: r(0, 99),
  PORTAMENTO_FOOT_SWITCH: r(0, 1),
  SUSTAIN: r(0, 1),
  PITCH_BEND_RANGE: r(0, 12),
  TRANSPOSE: r(0, 48),
  REVERB_RATE: r(0, 7),
  CHORUS: r(0, 1),
  FOOT_VOLUME: r(0, 99),
};

/** The hardware integer of a normalized value. */
export function rawOf(range: RawRange, norm: number | undefined): number {
  const n = Number.isFinite(norm) ? Math.min(1, Math.max(0, norm as number)) : 0;
  return Math.round(range.min + n * (range.max - range.min));
}

/** The normalized value of a hardware integer. */
export function normOf(range: RawRange, raw: number): number {
  if (range.max <= range.min) return 0;
  return Math.min(1, Math.max(0, (raw - range.min) / (range.max - range.min)));
}

/** The id of an operator's parameter. */
export const opId = (op: PanelOp, name: OpParam): string => `OP${op}_${name}`;

/** Every parameter id of the editor, in the order the plugin declares them. */
export function allParamIds(): string[] {
  const ids: string[] = [];
  for (const op of PANEL_OPS)
    for (const name of Object.keys(OP) as OpParam[]) ids.push(opId(op, name));
  ids.push(...Object.values(VOICE));
  ids.push(GLOBAL.MASTER_VOLUME, GLOBAL.MASTER_TUNE, GLOBAL.PATCH_VOLUME);
  for (let s = 1; s <= 5; s++) {
    ids.push(`SLOT${s}_TYPE`);
    for (let p = 0; p < 8; p++) ids.push(`SLOT${s}_P${p}`);
  }
  ids.push(GLOBAL.EFFECT_LOCK);
  for (let s = 1; s <= 5; s++) ids.push(`SLOT${s}_BYPASS`);
  ids.push(GLOBAL.OUTPUT_STAGE, GLOBAL.POLYPHONY, GLOBAL.FX_MASTER_BYPASS);
  return ids;
}
