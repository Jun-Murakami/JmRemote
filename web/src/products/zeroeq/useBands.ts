// ZeroEQ's bands as values, read from their parameters. The graph reads every band without React
// (bandValues with ParamAccess.get, on its own frame); each control of a band column follows its
// own parameter (BandStrip.tsx), so moving one band re-renders one knob.

import { isOn } from '../../core';
import { type BandDef, bandParamId, choiceIndex, FREQ, GAIN, Q, SLOPE_VALUES_DB } from './bands';

/** A band's values (what the graph draws). */
export interface BandValues {
  def: BandDef;
  on: boolean;
  freqHz: number;
  gainDb: number;
  q: number;
  slopeIdx: number;
  slopeDb: number;
}

/** A band's values from its parameters' normalized values (undefined: not listed yet → default). */
export function bandValues(
  def: BandDef,
  norm: (paramId: string) => number | undefined,
): BandValues {
  const slopeIdx = choiceIndex(
    norm(bandParamId.slope(def.index)) ?? def.defaultSlopeIdx / 5,
    SLOPE_VALUES_DB.length,
  );
  return {
    def,
    on: isOn(norm(bandParamId.on(def.index)) ?? (def.defaultOn ? 1 : 0)),
    freqHz: FREQ.fromNorm(norm(bandParamId.freq(def.index)) ?? FREQ.toNorm(def.defaultHz)),
    gainDb: GAIN.fromNorm(norm(bandParamId.gain(def.index)) ?? 0.5),
    q: Q.fromNorm(norm(bandParamId.q(def.index)) ?? Q.toNorm(def.defaultQ)),
    slopeIdx,
    slopeDb: SLOPE_VALUES_DB[slopeIdx],
  };
}
