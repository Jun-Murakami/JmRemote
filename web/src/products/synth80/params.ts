// Synth-80's editor parameters as the plugin exposes them (protocol param ids). The plugin builds
// the same list from its EParams (Synth-80 plugin/remote/SynthRemote.cpp); the readouts arrive as
// the plugin's displayText, formatted the way its own panel shows them ("4.0k Hz", "440.1 ms").
//
// Tone parameters and the per-section patch parameters (OCT SHIFT, ASSIGN MODE, GLIDE, PITCH
// BEND, MOD & AFTER TOUCH) exist once per tone: UPPER_<name> and LOWER_<name>. The rest is shared.

export type ToneSlot = 'upper' | 'lower';

/** Tone parameters (kUpper<Name> / kLower<Name>; RevSelect is unused and not exposed). */
export const TONE = {
  VCO_KEY_FOLLOW: 'VCO_KEY_FOLLOW',
  VCO_KEY_FOLLOW_SEL: 'VCO_KEY_FOLLOW_SEL',
  VCO1_MOD_MODE: 'VCO1_MOD_MODE',
  VCO1_RANGE: 'VCO1_RANGE',
  VCO1_WAVE: 'VCO1_WAVE',
  VCO2_MOD_MODE: 'VCO2_MOD_MODE',
  VCO2_RANGE: 'VCO2_RANGE',
  VCO2_WAVE: 'VCO2_WAVE',
  VCO2_FINE_TUNE: 'VCO2_FINE_TUNE',
  VCO_MIX: 'VCO_MIX',
  HPF_CUTOFF: 'HPF_CUTOFF',
  VCF_CUTOFF: 'VCF_CUTOFF',
  VCF_RESONANCE: 'VCF_RESONANCE',
  VCF_ENV_SELECT: 'VCF_ENV_SELECT',
  VCF_ENV_POLARITY: 'VCF_ENV_POLARITY',
  VCF_ENV_AMOUNT: 'VCF_ENV_AMOUNT',
  VCF_LFO_AMOUNT: 'VCF_LFO_AMOUNT',
  VCF_KEY_FOLLOW: 'VCF_KEY_FOLLOW',
  VCA_LEVEL: 'VCA_LEVEL',
  VCA_LFO_AMOUNT: 'VCA_LFO_AMOUNT',
  ENV1_ATTACK: 'ENV1_ATTACK',
  ENV1_DECAY: 'ENV1_DECAY',
  ENV1_SUSTAIN: 'ENV1_SUSTAIN',
  ENV1_RELEASE: 'ENV1_RELEASE',
  ENV1_KEY_FOLLOW: 'ENV1_KEY_FOLLOW',
  ENV1_DYNAMICS_ON: 'ENV1_DYNAMICS_ON',
  ENV2_ATTACK: 'ENV2_ATTACK',
  ENV2_DECAY: 'ENV2_DECAY',
  ENV2_SUSTAIN: 'ENV2_SUSTAIN',
  ENV2_RELEASE: 'ENV2_RELEASE',
  ENV2_KEY_FOLLOW: 'ENV2_KEY_FOLLOW',
  ENV2_DYNAMICS_ON: 'ENV2_DYNAMICS_ON',
  LFO1_RATE: 'LFO1_RATE',
  LFO1_WAVE: 'LFO1_WAVE',
  LFO1_DELAY: 'LFO1_DELAY',
  VCO_MOD_LFO_AMOUNT: 'VCO_MOD_LFO_AMOUNT',
  VCO_MOD_ENV1_AMOUNT: 'VCO_MOD_ENV1_AMOUNT',
  PULSE_WIDTH: 'PULSE_WIDTH',
  PWM_AMOUNT: 'PWM_AMOUNT',
  PWM_SOURCE: 'PWM_SOURCE',
  PWM_POLARITY: 'PWM_POLARITY',
  XMOD_MANUAL: 'XMOD_MANUAL',
  XMOD_ENV1_AMOUNT: 'XMOD_ENV1_AMOUNT',
  XMOD_POLARITY: 'XMOD_POLARITY',
  VCO_SYNC: 'VCO_SYNC',
  DYNAMICS_TIME: 'DYNAMICS_TIME',
  DYNAMICS_LEVEL: 'DYNAMICS_LEVEL',
  EG_RESET: 'EG_RESET',
  LFO1_SYNC_ON: 'LFO1_SYNC_ON',
  LFO1_SYNC_DIV: 'LFO1_SYNC_DIV',
  VCO1_RANGE_KNOB: 'VCO1_RANGE_KNOB',
  VCO1_RANGE_SEMI: 'VCO1_RANGE_SEMI',
  VCO2_RANGE_KNOB: 'VCO2_RANGE_KNOB',
  VCO2_RANGE_SEMI: 'VCO2_RANGE_SEMI',
} as const;

/** Per-section patch parameters (k<Name> for Upper, kLower<Name> for Lower). */
export const SECTION = {
  OCTAVE_SHIFT: 'OCTAVE_SHIFT',
  ASSIGN_MODE: 'ASSIGN_MODE',
  UNISON_DETUNE: 'UNISON_DETUNE',
  HOLD_MODE: 'HOLD_MODE',
  PORTAMENTO_TIME: 'PORTAMENTO_TIME',
  BEND_RANGE: 'BEND_RANGE',
  VCO1_BEND_MODE: 'VCO1_BEND_MODE',
  VCO2_BEND_MODE: 'VCO2_BEND_MODE',
  AFTERTOUCH_SENS: 'AFTERTOUCH_SENS',
  LFO2_RATE: 'LFO2_RATE',
  LFO2_MODE: 'LFO2_MODE',
  LFO2_SYNC_ON: 'LFO2_SYNC_ON',
  LFO2_SYNC_DIV: 'LFO2_SYNC_DIV',
} as const;

/** Shared parameters (one value for both tones). The effect rack's ids are those of Synth-80 FX. */
export const GLOBAL = {
  MASTER_VOLUME: 'MASTER_VOLUME',
  MASTER_TUNE: 'MASTER_TUNE',
  MASTER_DYN_SENS: 'MASTER_DYN_SENS',
  STEREO_MODE: 'STEREO_MODE',
  KEY_MODE: 'KEY_MODE',
  SPLIT_POINT: 'SPLIT_POINT',
  BALANCE: 'BALANCE',
  OVERSAMPLING: 'OVERSAMPLING',
  POLYPHONY: 'POLYPHONY',
  PATCH_VOLUME: 'PATCH_VOLUME',
  FX_MASTER_BYPASS: 'FX_MASTER_BYPASS',
  EFFECT_LOCK: 'EFFECT_LOCK',
} as const;

export type ToneParam = keyof typeof TONE;
export type SectionParam = keyof typeof SECTION;

/** The id of a per-tone parameter (tone or per-section patch) for one tone. */
export const slotId = (slot: ToneSlot, name: ToneParam | SectionParam): string =>
  `${slot === 'lower' ? 'LOWER' : 'UPPER'}_${name}`;

/** Every parameter id of the editor, in the order the plugin declares them. */
export function allParamIds(): string[] {
  const ids: string[] = [];
  for (const slot of ['upper', 'lower'] as const) {
    for (const name of Object.keys(TONE) as ToneParam[]) ids.push(slotId(slot, name));
    for (const name of Object.keys(SECTION) as SectionParam[]) ids.push(slotId(slot, name));
  }
  ids.push(...Object.values(GLOBAL));
  for (let s = 1; s <= 5; s++) {
    ids.push(`SLOT${s}_TYPE`);
    for (let p = 0; p < 8; p++) ids.push(`SLOT${s}_P${p}`);
    ids.push(`SLOT${s}_BYPASS`);
  }
  return ids;
}
