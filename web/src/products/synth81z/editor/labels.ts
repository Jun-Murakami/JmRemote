// The panel's labels and colours (Synth81Z webui synth81z-params.ts, components/tx81z/opColors.ts).
// Selectors list their options top to bottom; `*_ORDER` gives each option's parameter value when
// the list is not in value order ("the off state at the bottom", as the plugin's switches).
import type { PanelOp } from '../params';

export const ON_OFF_LABELS = ['On', 'Off'] as const;
export const ON_OFF_ORDER = [1, 0] as const;
export const FIXED_LABELS = ['Ratio', 'Fixed'] as const;
export const DETUNE_LABELS = ['+3', '+2', '+1', '0', '-1', '-2', '-3'] as const;
export const DETUNE_ORDER = [6, 5, 4, 3, 2, 1, 0] as const;
export const EG_SHIFT_LABELS = ['12dB', '24dB', '48dB', 'Off'] as const;
export const EG_SHIFT_ORDER = [3, 2, 1, 0] as const;
export const LFO_WAVE_LABELS = ['Saw Up', 'Square', 'Triangle', 'S/Hold'] as const;
export const POLY_MONO_LABELS = ['Poly', 'Mono'] as const;
export const PORTA_MODE_LABELS = ['Full Time', 'Fingered'] as const;
/** The foot switch jack: SUSTAIN 1 = Sustain, 0 = Portamento (PORTAMENTO_FOOT_SWITCH = 1 − SUSTAIN). */
export const FOOT_SWITCH_LABELS = ['Sustain', 'Porta'] as const;
export const FOOT_SWITCH_ORDER = [1, 0] as const;
export const POLYPHONY_LABELS = ['8', '16', '24', '32'] as const;
export const OP_WAVE_LABELS = ['W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7', 'W8'] as const;

/**
 * The densest selector of an operator row (DETUNE's 7 options): every selector in the row takes
 * its buttons' height from this many rows, so their buttons are the same size.
 */
export const OP_SELECTOR_ROWS = DETUNE_LABELS.length;

/** The voice column's strips and controls (the hardware's vermillion), the operator rows' white. */
export const VOICE_STRIP = '#d82332';
export const OP_STRIP = '#d0d8dd';

/** Each operator's colour: its name bar and its box in the algorithm diagram. */
export const OP_COLORS: Readonly<Record<PanelOp, string>> = {
  1: '#29bfff',
  2: '#00d5c3',
  3: '#e4df00',
  4: '#ff681c',
};
/** The operator rows' faint background. */
export const OP_BACKGROUND_COLORS: Readonly<Record<PanelOp, string>> = {
  1: '#44b4e4',
  2: '#1bbaad',
  3: '#c8c41d',
  4: '#e37138',
};
/** The operator rows' frames and their output arrows (drawn at OP_FRAME_ALPHA). */
export const OP_FRAME_COLORS: Readonly<Record<PanelOp, string>> = {
  1: '#4eb0da',
  2: '#25b0a4',
  3: '#bcb928',
  4: '#d77544',
};
export const OP_BOX_FILL_ALPHA = 0.18;
export const OP_FRAME_ALPHA = 0.6;
/** The lanes beside the operator rows: modulation red, audio blue. */
export const LANE_MOD = '#ff6b6b';
