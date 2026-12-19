// The option lists the Synth-80 panel shows (Synth-80 webui/src/synth80-params.ts). Their order
// is the parameter's value order: option i is normalized i / (count - 1).

export const VCO_KEY_FOLLOW_LABELS = ['VCO-1', 'OFF', 'VCO-2'] as const;
export const MOD_MODE_LABELS = ['NRM', 'OFF', 'INV'] as const;
export const VCO1_RANGES = ["32'", "16'", "8'", "4'", "2'"] as const;
export const VCO2_RANGES = ['LOW', "32'", "16'", "8'", "4'", "2'", 'HI'] as const;
export const VCO1_WAVES = ['Triangle', 'Sawtooth', 'Pulse', 'Square'] as const;
export const VCO2_WAVES = ['Triangle', 'Sawtooth', 'Pulse', 'Noise'] as const;
export const LFO_WAVES = ['Triangle', 'Saw Up', 'Saw Down', 'Square', 'Random'] as const;
export const VCF_ENV_LABELS = ['ENV-1', 'ENV-2'] as const;
export const POLARITY_LABELS = ['NRM', 'INV'] as const;
export const ON_OFF_LABELS = ['On', 'Off'] as const;
export const PWM_SOURCE_LABELS = ['ENV-1', 'LFO-1', 'KBD'] as const;
export const SYNC_LABELS = ['Off', '1→2', '2→1'] as const;
export const LFO2_MODE_LABELS = ['VCO', 'VCF'] as const;
export const BEND_MODE_LABELS = ['Wide', 'Norm', 'Off'] as const;
/** Key Mode as the panel lists it; KEY_MODE_VALUE_ORDER maps each row to the parameter's value. */
export const KEY_MODE_DISPLAY_LABELS = ['Whole', 'Dual', 'Split-1', 'Split-2'] as const;
export const KEY_MODE_VALUE_ORDER = [0, 3, 2, 1] as const;
export const OCTAVE_SHIFT_LABELS = ['-2', '-1', 'Norm', '+1', '+2'] as const;
export const ASSIGN_MODE_LABELS = ['Solo', 'Unison-1', 'Unison-2', 'Poly-1', 'Poly-2'] as const;
export const HOLD_MODE_LABELS = ['MIDI', 'On', 'Off'] as const;
export const OVERSAMPLING_LABELS = ['Off', '2x', '4x'] as const;
export const POLYPHONY_LABELS = ['8', '12', '16', '20', '24'] as const;
export const STEREO_MODE_LABELS = ['Mix', 'Separate'] as const;

/** Rows every selector of the tone rows is laid out for (the tallest list, VCO-2 RANGE). */
export const EDITOR_SELECTOR_ROWS = VCO2_RANGES.length;

/** Semitone steps of the VCO RANGE knob (32'C .. 2'C). */
export const VCO_RANGE_SEMI_STEPS = 49;
