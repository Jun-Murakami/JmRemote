import Box from '@mui/material/Box';
import { useMemo } from 'react';
import {
  enumIndex,
  enumNorm,
  useActiveInstance,
  useLevelFieldIndex,
  useParam,
  type WaveformFields,
  ZERO_METER_FOOTER,
  ZERO_METER_HEADER,
  ZERO_METERING_MODES,
  ZERO_THIN_BAR,
  ZeroIoMeterBlock,
  ZeroThinGrOut,
  ZeroWaveformView,
  zeroIoReaders,
  zeroWaveformFields,
} from '../../core';
import { gainDbFromNorm } from './params';

// The centre of ZeroLimit's plugin window (App.tsx + VUMeter.tsx): IN (L/R), GR and OUT (L/R)
// meters with their hold read-outs and the Peak / RMS / Momentary button, or in Waveform mode the
// waveform with thin GR and OUT bars beside it. The meters are the shared Zero series parts
// (core/zero/ZeroIoMeters.tsx, also used by ZeroComp).

export const METER_HEADER = ZERO_METER_HEADER;
export const METER_FOOTER = ZERO_METER_FOOTER;
const GAP = 2;

export interface MeterCenterProps {
  width: number;
  /** Height of the bars (and of the faders beside them). */
  height: number;
}

/** The waveform with its threshold line: the only part here that follows THRESHOLD (moving it
 *  redraws the waveform's overlay, not the meters). */
function ThresholdWaveform({
  width,
  height,
  fields,
}: {
  width: number;
  height: number;
  fields: WaveformFields | null;
}) {
  const threshold = useParam('THRESHOLD');
  return (
    <ZeroWaveformView
      width={width}
      height={height}
      thresholdDb={gainDbFromNorm(threshold.param?.value ?? 1)}
      fields={fields}
    />
  );
}

export function MeterCenter({ width, height }: MeterCenterProps) {
  const { missing } = useActiveInstance();
  const fields = useLevelFieldIndex();
  const display = useParam('DISPLAY_MODE');
  const mode = useParam('METERING_MODE');
  const waveformMode = display.param ? enumIndex(display.param.value, 2) === 1 : false;
  const modeCount = ZERO_METERING_MODES.length;
  const modeIndex = mode.param ? enumIndex(mode.param.value, modeCount) : 0;

  const readers = useMemo(() => zeroIoReaders(fields), [fields]);
  const wfFields = useMemo(() => zeroWaveformFields(fields), [fields]);

  if (waveformMode) {
    const waveWidth = Math.max(40, width - ZERO_THIN_BAR * 2 - GAP * 2);
    return (
      <Box
        sx={{
          display: 'flex',
          gap: `${GAP}px`,
          alignItems: 'flex-start',
          justifyContent: 'center',
        }}
      >
        <Box sx={{ display: 'flex', flexDirection: 'column' }}>
          <Box sx={{ height: METER_HEADER }} />
          <ThresholdWaveform width={waveWidth} height={height} fields={wfFields} />
          <Box sx={{ height: METER_FOOTER, mt: '2px' }} />
        </Box>
        <ZeroThinGrOut readers={readers} height={height} />
      </Box>
    );
  }

  return (
    <ZeroIoMeterBlock
      readers={readers}
      modeIndex={modeIndex}
      width={width}
      height={height}
      modeDisabled={missing || !mode.param}
      onCycleMode={() => mode.commit(enumNorm((modeIndex + 1) % modeCount, modeCount))}
    />
  );
}
