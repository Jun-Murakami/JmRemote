import { useParam } from '../../core';
import { ScFilterRow, SliderRow } from '../zerocomp/ControlRows';
import {
  ATTACK,
  ATTACK_MARKS,
  formatMs,
  HOLD,
  HOLD_MARKS,
  HYSTERESIS,
  HYSTERESIS_MARKS,
  KNEE,
  KNEE_MARKS,
  RANGE,
  RANGE_MARKS,
  RELEASE,
  RELEASE_MARKS,
} from './params';

// ZeroGate's horizontal controls: ZeroComp's rows with a wider label ("Hysteresis"). Each follows
// its own parameter only.

const LABEL_WIDTH = 74;
const oneDecimal = (v: number) => v.toFixed(1);

/** How far it turns down at most: filled from 0 (the right end) to the thumb. */
export function RangeRow() {
  return (
    <SliderRow
      label="Range"
      labelWidth={LABEL_WIDTH}
      control={useParam('RANGE_DB')}
      range={RANGE}
      marks={RANGE_MARKS}
      format={oneDecimal}
      unit="dB"
      fillFrom="right"
      negate
    />
  );
}

export function HysteresisRow() {
  return (
    <SliderRow
      label="Hysteresis"
      labelWidth={LABEL_WIDTH}
      control={useParam('HYSTERESIS_DB')}
      range={HYSTERESIS}
      marks={HYSTERESIS_MARKS}
      format={oneDecimal}
      unit="dB"
    />
  );
}

export function KneeRow() {
  return (
    <SliderRow
      label="Knee"
      labelWidth={LABEL_WIDTH}
      control={useParam('KNEE_DB')}
      range={KNEE}
      marks={KNEE_MARKS}
      format={oneDecimal}
      unit="dB"
    />
  );
}

export function AttackRow() {
  return (
    <SliderRow
      label="Attack"
      labelWidth={LABEL_WIDTH}
      control={useParam('ATTACK_MS')}
      range={ATTACK}
      marks={ATTACK_MARKS}
      format={formatMs}
      unit="ms"
    />
  );
}

export function HoldRow() {
  return (
    <SliderRow
      label="Hold"
      labelWidth={LABEL_WIDTH}
      control={useParam('HOLD_MS')}
      range={HOLD}
      marks={HOLD_MARKS}
      format={formatMs}
      unit="ms"
    />
  );
}

export function ReleaseRow() {
  return (
    <SliderRow
      label="Release"
      labelWidth={LABEL_WIDTH}
      control={useParam('RELEASE_MS')}
      range={RELEASE}
      marks={RELEASE_MARKS}
      format={formatMs}
      unit="ms"
    />
  );
}

export function FilterRow({ kind }: { kind: 'hpf' | 'lpf' }) {
  return <ScFilterRow kind={kind} labelWidth={LABEL_WIDTH} />;
}
