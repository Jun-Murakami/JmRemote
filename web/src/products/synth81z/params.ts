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
