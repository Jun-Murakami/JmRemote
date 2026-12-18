// The eleven bands of the open ZeroEQ as values and controls (one useParam per parameter; the
// band count is fixed, so the hook order never changes).

import { isOn, type ParamControl, useParam } from '../../core';
import {
  BANDS,
  type BandDef,
  bandParamId,
  choiceIndex,
  FREQ,
  GAIN,
  Q,
  SLOPE_VALUES_DB,
} from './bands';

export interface BandState {
  def: BandDef;
  on: boolean;
  freqHz: number;
  gainDb: number;
  q: number;
  slopeIdx: number;
  slopeDb: number;
  controls: {
    on: ParamControl;
    freq: ParamControl;
    gain: ParamControl;
    q: ParamControl;
    slope: ParamControl;
  };
}

function useBand(def: BandDef): BandState {
  const on = useParam(bandParamId.on(def.index));
  const freq = useParam(bandParamId.freq(def.index));
  const gain = useParam(bandParamId.gain(def.index));
  const q = useParam(bandParamId.q(def.index));
  const slope = useParam(bandParamId.slope(def.index));
  const slopeIdx = choiceIndex(
    slope.param?.value ?? def.defaultSlopeIdx / 5,
    SLOPE_VALUES_DB.length,
  );
  return {
    def,
    on: isOn(on.param?.value ?? (def.defaultOn ? 1 : 0)),
    freqHz: FREQ.fromNorm(freq.param?.value ?? FREQ.toNorm(def.defaultHz)),
    gainDb: GAIN.fromNorm(gain.param?.value ?? 0.5),
    q: Q.fromNorm(q.param?.value ?? Q.toNorm(def.defaultQ)),
    slopeIdx,
    slopeDb: SLOPE_VALUES_DB[slopeIdx],
    controls: { on, freq, gain, q, slope },
  };
}

/** The eleven bands, low to high (written out: hooks may not run in a loop). */
export function useBands(): BandState[] {
  const b0 = useBand(BANDS[0]);
  const b1 = useBand(BANDS[1]);
  const b2 = useBand(BANDS[2]);
  const b3 = useBand(BANDS[3]);
  const b4 = useBand(BANDS[4]);
  const b5 = useBand(BANDS[5]);
  const b6 = useBand(BANDS[6]);
  const b7 = useBand(BANDS[7]);
  const b8 = useBand(BANDS[8]);
  const b9 = useBand(BANDS[9]);
  const b10 = useBand(BANDS[10]);
  return [b0, b1, b2, b3, b4, b5, b6, b7, b8, b9, b10];
}
