// Demo Mode's Synth81Z parameters: every parameter the plugin declares, in its order, with the
// readouts its panel writes (synth81z tests/remote-param-display.json): integers as the TX81Z
// shows them ("31", "+3", "255Hz"), the named choices, and the effect rack shared with Synth-80.
// The sound is an FM electric piano on algorithm 5, so the panel has something to show.
import type { ParamDescriptor } from '../../protocol/types';
import { DEMO_TYPES, formatDisplayText as formatFxText, slotParams } from '../synth80fx/demo';
import {
  allParamIds,
  OP,
  OP_RANGES,
  type OpParam,
  opId,
  PANEL_OPS,
  type PanelOp,
  type RawRange,
  rawOf,
  VOICE,
  VOICE_RANGES,
  type VoiceParam,
} from './params';

const OFF_ON = ['Off', 'On'] as const;

/** A parameter's labels when the plugin names its values (else the integer is shown). */
const OP_LABELS: Partial<Record<OpParam, readonly string[]>> = {
  OPERATOR_ENABLE: OFF_ON,
  WAVEFORM: ['W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7', 'W8'],
  FIXED_FREQUENCY: ['Ratio', 'Fixed'],
  FIXED_FREQUENCY_RANGE: ['255Hz', '510Hz', '1kHz', '2kHz', '4kHz', '8kHz', '16kHz', '32kHz'],
  EG_SHIFT: ['Off', '48dB', '24dB', '12dB'],
  AMPLITUDE_MOD_ENABLE: OFF_ON,
};
const VOICE_LABELS: Partial<Record<VoiceParam, readonly string[]>> = {
  LFO_WAVE: ['Saw Up', 'Square', 'Triangle', 'S/Hold'],
  LFO_SYNC: OFF_ON,
  POLY_MONO: ['Poly', 'Mono'],
  PORTAMENTO_MODE: ['Full Time', 'Fingered'],
  PORTAMENTO_FOOT_SWITCH: OFF_ON,
  SUSTAIN: ['Porta', 'Sustain'],
  REVERB_RATE: ['Off', '1', '2', '3', '4', '5', '6', '7'],
  CHORUS: OFF_ON,
};
/** Shown from a centre (signed): DETUNE -3..+3, TRANSPOSE -24..+24. */
const SIGNED: Partial<Record<string, number>> = { DETUNE: -3, TRANSPOSE: -24 };

const GLOBAL_LABELS: Record<string, readonly string[]> = {
  EFFECT_LOCK: OFF_ON,
  OUTPUT_STAGE: OFF_ON,
  POLYPHONY: ['8', '16', '24', '32'],
  FX_MASTER_BYPASS: OFF_ON,
};

interface Spec {
  name: string;
  range: RawRange;
  labels?: readonly string[];
  /** Added to the integer for the readout (ALGORITHM 0..7 reads 1..8). */
  offset?: number;
  signed?: boolean;
}

const SPECS = new Map<string, Spec>();
for (const op of PANEL_OPS) {
  for (const name of Object.keys(OP) as OpParam[]) {
    SPECS.set(opId(op, name), {
      name: `OP${op} ${name}`,
      range: OP_RANGES[name],
      labels: OP_LABELS[name],
      offset: SIGNED[name],
      signed: SIGNED[name] !== undefined,
    });
  }
}
for (const name of Object.keys(VOICE) as VoiceParam[]) {
  SPECS.set(name, {
    name,
    range: VOICE_RANGES[name],
    labels: VOICE_LABELS[name],
    offset: name === 'ALGORITHM' ? 1 : SIGNED[name],
    signed: SIGNED[name] !== undefined,
  });
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

/** The readout as the plugin's panel writes it. */
export function formatSynth81zText(id: string, norm: number): string {
  const spec = SPECS.get(id);
  if (spec) {
    const raw = rawOf(spec.range, norm);
    if (spec.labels) return spec.labels[raw - spec.range.min] ?? '';
    const shown = raw + (spec.offset ?? 0);
    return spec.signed ? signed(shown) : String(shown);
  }
  const labels = GLOBAL_LABELS[id];
  if (labels) return labels[Math.round(clamp01(norm) * (labels.length - 1))] ?? '';
  if (id === 'MASTER_VOLUME') return `${(-30 + clamp01(norm) * 42).toFixed(1)} dB`;
  if (id === 'MASTER_TUNE') return signed(Math.round(-64 + clamp01(norm) * 127));
  if (id === 'PATCH_VOLUME') {
    const db = -12 + clamp01(norm) * 24;
    return `${db >= 0 ? '+' : ''}${db.toFixed(1)} dB`;
  }
  return formatFxText(id, norm);
}

/** The demo voice, in hardware integers (unlisted parameters start at their minimum). */
const VOICE_VALUES: Partial<Record<VoiceParam, number>> = {
  ALGORITHM: 4,
  FEEDBACK: 5,
  LFO_WAVE: 2,
  LFO_SPEED: 35,
  LFO_DELAY: 20,
  LFO_PITCH_MOD_DEPTH: 6,
  PITCH_MOD_SENSITIVITY: 3,
  AMP_MOD_SENSITIVITY: 1,
  MOD_WHEEL_PITCH: 50,
  PORTAMENTO_TIME: 12,
  PITCH_BEND_RANGE: 2,
  TRANSPOSE: 24,
  SUSTAIN: 1,
};
const OP_VALUES: Record<PanelOp, Partial<Record<OpParam, number>>> = {
  1: { FREQUENCY: 4, OUTPUT_LEVEL: 99, ATTACK_RATE: 31, DECAY1_RATE: 9, DECAY1_LEVEL: 10 },
  2: { FREQUENCY: 42, OUTPUT_LEVEL: 64, ATTACK_RATE: 31, DECAY1_RATE: 14, DECAY1_LEVEL: 0 },
  3: { WAVEFORM: 1, FREQUENCY: 4, OUTPUT_LEVEL: 90, DECAY1_RATE: 6, DECAY1_LEVEL: 12 },
  4: { WAVEFORM: 4, FREQUENCY: 10, DETUNE: 4, OUTPUT_LEVEL: 58, DECAY1_RATE: 12 },
};
const OP_COMMON: Partial<Record<OpParam, number>> = {
  OPERATOR_ENABLE: 1,
  DETUNE: 3,
  ATTACK_RATE: 28,
  DECAY1_LEVEL: 6,
  DECAY2_RATE: 3,
  RELEASE_RATE: 7,
  RATE_SCALING: 1,
};

function rawValue(id: string): number | undefined {
  const m = /^OP([1-4])_(.+)$/.exec(id);
  if (m) {
    const op = Number(m[1]) as PanelOp;
    const name = m[2] as OpParam;
    return OP_VALUES[op][name] ?? OP_COMMON[name];
  }
  return VOICE_VALUES[id as VoiceParam];
}

const GLOBAL_DEFAULTS: Record<string, number> = {
  MASTER_VOLUME: 30 / 42,
  MASTER_TUNE: 64 / 127,
  PATCH_VOLUME: 0.5,
  EFFECT_LOCK: 0,
  OUTPUT_STAGE: 1,
  POLYPHONY: 1 / 3,
  FX_MASTER_BYPASS: 0,
};

function descriptor(id: string): ParamDescriptor | null {
  const spec = SPECS.get(id);
  if (spec) {
    const raw = rawValue(id) ?? spec.range.min;
    const span = spec.range.max - spec.range.min;
    const value = span > 0 ? (raw - spec.range.min) / span : 0;
    return {
      id,
      name: spec.name,
      kind: spec.labels ? 'enum' : 'float',
      ...(spec.labels
        ? { labels: [...spec.labels] }
        : { minReal: spec.range.min, maxReal: spec.range.max }),
      defaultNorm: value,
      value,
      displayText: formatSynth81zText(id, value),
    };
  }
  const value = GLOBAL_DEFAULTS[id];
  if (value === undefined) return null;
  const labels = GLOBAL_LABELS[id];
  return {
    id,
    name: id,
    kind: labels ? 'enum' : 'float',
    ...(labels ? { labels: [...labels] } : {}),
    defaultNorm: value,
    value,
    displayText: formatSynth81zText(id, value),
  };
}

/** Every parameter in the plugin's order (the effect slots from Synth-80 FX's demo). */
export function synth81zDemoParams(): ParamDescriptor[] {
  const slots = new Map(
    Array.from({ length: 5 }, (_, s) => slotParams(s))
      .flat()
      .map((p) => [p.id, p]),
  );
  const out: ParamDescriptor[] = [];
  for (const id of allParamIds()) {
    const p = descriptor(id) ?? slots.get(id);
    if (p) out.push(p);
  }
  return out;
}

export { DEMO_TYPES as DEMO_FX_TYPES };
