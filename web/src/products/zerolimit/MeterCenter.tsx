import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useMemo } from 'react';
import {
  enumIndex,
  enumNorm,
  formatMeterDb,
  type LevelFrame,
  type MeterReader,
  type MeterScale,
  useActiveInstance,
  useLevelFieldIndex,
  useMeterHold,
  useParam,
  type WaveformFields,
  ZeroGainReductionBar,
  ZeroMeterBar,
  ZeroWaveformView,
} from '../../core';
import { gainDbFromNorm } from './params';

// The centre of ZeroLimit's plugin window (App.tsx + VUMeter.tsx): IN (L/R), GR and OUT (L/R)
// meters with their hold read-outs and the Peak / RMS / Momentary button, or in Waveform mode the
// waveform with thin GR and OUT bars beside it.

/** Level bars: -30..0 dB, linear (the plugin's MIN_DB and -15 dB at half height). */
const LEVEL_SCALE: MeterScale = { minDb: -30, maxDb: 0, midDb: -15 };
const LEVEL_MARKS = [-3, -6, -9, -12, -18, -24] as const;
/** Momentary bars: -60..0 LKFS on the same curve. */
const LKFS_SCALE: MeterScale = { minDb: -60, maxDb: 0, midDb: -30 };
const LKFS_MARKS = [0, -6, -12, -18, -24, -30, -40, -50, -60] as const;
const MODES = ['Peak', 'RMS', 'Momentary'] as const;
/** Header above the bars (labels), as the plugin's 36 px header. */
export const METER_HEADER = 36;
/** Hold read-out row under the bars. */
export const METER_FOOTER = 16;
const GAP = 2;
const GR_WIDE = 40;
const THIN_BAR = 18;

function reader(index: number | undefined, floor: number): MeterReader {
  return (levels: LevelFrame) => {
    if (index === undefined || !levels || index >= levels.length) return floor;
    const v = levels[index];
    return Number.isFinite(v) ? v : floor;
  };
}

function maxReader(a: MeterReader, b: MeterReader): MeterReader {
  return (levels: LevelFrame) => Math.max(a(levels), b(levels));
}

function HeaderLabel({ children, width }: { children: string; width: number }) {
  return (
    <Typography
      sx={{
        width,
        textAlign: 'center',
        fontSize: '9px',
        lineHeight: 1,
        fontWeight: 500,
        color: 'text.secondary',
      }}
    >
      {children}
    </Typography>
  );
}

function HoldButton({
  label,
  onReset,
  children,
}: {
  label: string;
  onReset: () => void;
  children: React.ReactNode;
}) {
  return (
    <Box
      component="button"
      type="button"
      aria-label={label}
      onClick={onReset}
      sx={{
        all: 'unset',
        height: METER_FOOTER,
        mt: '2px',
        display: 'flex',
        gap: `${GAP}px`,
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
        touchAction: 'manipulation',
      }}
    >
      {children}
    </Box>
  );
}

function HoldText({ text, width }: { text: string; width: number }) {
  return (
    <Typography
      variant="caption"
      sx={{ fontSize: '10px', lineHeight: 1, width, textAlign: 'center', whiteSpace: 'nowrap' }}
    >
      {text}
    </Typography>
  );
}

/**
 * IN or OUT: L / R bars (Peak or RMS) or one LKFS bar (Momentary), with hold read-outs. Keyed by
 * the metering mode, so switching modes starts the holds afresh (as the plugin does).
 */
function LevelColumn({
  title,
  left,
  right,
  momentary,
  width,
  height,
}: {
  title: string;
  left: MeterReader;
  right: MeterReader;
  momentary: MeterReader | null;
  width: number;
  height: number;
}) {
  const barWidth = Math.max(4, Math.floor((width - GAP) / 2));
  const holdL = useMeterHold(momentary ?? left, momentary ? LKFS_SCALE.minDb : LEVEL_SCALE.minDb);
  const holdR = useMeterHold(right, LEVEL_SCALE.minDb);
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width }}>
      <Box
        sx={{
          height: METER_HEADER,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          alignItems: 'center',
          pt: '10px',
          pb: '3px',
        }}
      >
        <Typography
          sx={{ fontSize: '9px', lineHeight: 1, fontWeight: 600, color: 'text.secondary' }}
        >
          {title}
        </Typography>
        {momentary ? (
          <HeaderLabel width={width}>LKFS</HeaderLabel>
        ) : (
          <Box sx={{ display: 'flex', gap: `${GAP}px` }}>
            <HeaderLabel width={barWidth}>L</HeaderLabel>
            <HeaderLabel width={barWidth}>R</HeaderLabel>
          </Box>
        )}
      </Box>
      {momentary ? (
        <ZeroMeterBar
          read={momentary}
          scale={LKFS_SCALE}
          marks={LKFS_MARKS}
          width={width}
          height={height}
        />
      ) : (
        <Box sx={{ display: 'flex', gap: `${GAP}px` }}>
          <ZeroMeterBar
            read={left}
            scale={LEVEL_SCALE}
            marks={LEVEL_MARKS}
            width={barWidth}
            height={height}
          />
          <ZeroMeterBar
            read={right}
            scale={LEVEL_SCALE}
            marks={LEVEL_MARKS}
            width={barWidth}
            height={height}
          />
        </Box>
      )}
      <HoldButton
        label={`Reset ${title} hold`}
        onReset={() => {
          holdL.reset();
          holdR.reset();
        }}
      >
        {momentary ? (
          <HoldText text={formatMeterDb(holdL.hold, LKFS_SCALE.minDb)} width={width} />
        ) : (
          <>
            <HoldText text={formatMeterDb(holdL.hold, LEVEL_SCALE.minDb)} width={barWidth} />
            <HoldText text={formatMeterDb(holdR.hold, LEVEL_SCALE.minDb)} width={barWidth} />
          </>
        )}
      </HoldButton>
    </Box>
  );
}

function GrColumn({
  read,
  width,
  height,
  compact,
}: {
  read: MeterReader;
  width: number;
  height: number;
  compact: boolean;
}) {
  const hold = useMeterHold(read, 0);
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width }}>
      <Box sx={{ height: METER_HEADER, display: 'flex', alignItems: 'flex-end', pb: '3px' }}>
        <HeaderLabel width={width}>GR</HeaderLabel>
      </Box>
      <ZeroGainReductionBar read={read} width={width} height={height} compact={compact} />
      <HoldButton label="Reset gain reduction hold" onReset={hold.reset}>
        <HoldText text={`-${Math.max(0, hold.hold).toFixed(1)}`} width={width} />
      </HoldButton>
    </Box>
  );
}

function ThinOutColumn({ read, height }: { read: MeterReader; height: number }) {
  const hold = useMeterHold(read, LEVEL_SCALE.minDb);
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: THIN_BAR }}>
      <Box sx={{ height: METER_HEADER, display: 'flex', alignItems: 'flex-end', pb: '3px' }}>
        <HeaderLabel width={THIN_BAR}>OUT</HeaderLabel>
      </Box>
      <ZeroMeterBar
        read={read}
        scale={LEVEL_SCALE}
        marks={LEVEL_MARKS}
        width={THIN_BAR}
        height={height}
      />
      <HoldButton label="Reset OUT hold" onReset={hold.reset}>
        <HoldText text={formatMeterDb(hold.hold, LEVEL_SCALE.minDb)} width={THIN_BAR + 8} />
      </HoldButton>
    </Box>
  );
}

/** The waveform slice fields wfCount, wfPeak0.., wfGr0.. of the level frames, or null. */
function waveformFields(fields: Readonly<Record<string, number>>): WaveformFields | null {
  const count = fields.wfCount;
  if (count === undefined) return null;
  const peaks: number[] = [];
  const grDbs: number[] = [];
  for (let i = 0; fields[`wfPeak${i}`] !== undefined && fields[`wfGr${i}`] !== undefined; i++) {
    peaks.push(fields[`wfPeak${i}`]);
    grDbs.push(fields[`wfGr${i}`]);
  }
  return { count, peaks, grDbs };
}

export interface MeterCenterProps {
  width: number;
  /** Height of the bars (and of the faders beside them). */
  height: number;
}

export function MeterCenter({ width, height }: MeterCenterProps) {
  const { missing } = useActiveInstance();
  const fields = useLevelFieldIndex();
  const display = useParam('DISPLAY_MODE');
  const mode = useParam('METERING_MODE');
  const threshold = useParam('THRESHOLD');
  const waveformMode = display.param ? enumIndex(display.param.value, 2) === 1 : false;
  const modeIndex = mode.param ? enumIndex(mode.param.value, MODES.length) : 0;

  const r = useMemo(
    () => ({
      inPeakL: reader(fields.inPeakL, LEVEL_SCALE.minDb),
      inPeakR: reader(fields.inPeakR, LEVEL_SCALE.minDb),
      outPeakL: reader(fields.outPeakL, LEVEL_SCALE.minDb),
      outPeakR: reader(fields.outPeakR, LEVEL_SCALE.minDb),
      inRmsL: reader(fields.inRmsL, LEVEL_SCALE.minDb),
      inRmsR: reader(fields.inRmsR, LEVEL_SCALE.minDb),
      outRmsL: reader(fields.outRmsL, LEVEL_SCALE.minDb),
      outRmsR: reader(fields.outRmsR, LEVEL_SCALE.minDb),
      inMomentary: reader(fields.inMomentary, LKFS_SCALE.minDb),
      outMomentary: reader(fields.outMomentary, LKFS_SCALE.minDb),
      gr: reader(fields.grDb, 0),
    }),
    [fields],
  );
  const outMax = useMemo(() => maxReader(r.outPeakL, r.outPeakR), [r]);
  const wfFields = useMemo(() => waveformFields(fields), [fields]);
  const thresholdDb = gainDbFromNorm(threshold.param?.value ?? 1);

  const cycleMode = () => {
    if (!mode.param) return;
    mode.commit(enumNorm((modeIndex + 1) % MODES.length, MODES.length));
  };

  if (waveformMode) {
    const waveWidth = Math.max(40, width - THIN_BAR * 2 - GAP * 2);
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
          <ZeroWaveformView
            width={waveWidth}
            height={height}
            thresholdDb={thresholdDb}
            fields={wfFields}
          />
          <Box sx={{ height: METER_FOOTER, mt: '2px' }} />
        </Box>
        <GrColumn read={r.gr} width={THIN_BAR} height={height} compact />
        <ThinOutColumn read={outMax} height={height} />
      </Box>
    );
  }

  const grWidth = width < 260 ? 24 : GR_WIDE;
  const columnWidth = Math.max(16, Math.floor((width - grWidth - GAP * 2) / 2));
  const set = modeIndex === 1 ? 'rms' : 'peak';
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <Box sx={{ display: 'flex', gap: `${GAP}px`, alignItems: 'flex-start' }}>
        <LevelColumn
          key={`in-${modeIndex}`}
          title="IN"
          left={set === 'rms' ? r.inRmsL : r.inPeakL}
          right={set === 'rms' ? r.inRmsR : r.inPeakR}
          momentary={modeIndex === 2 ? r.inMomentary : null}
          width={columnWidth}
          height={height}
        />
        <GrColumn read={r.gr} width={grWidth} height={height} compact={false} />
        <LevelColumn
          key={`out-${modeIndex}`}
          title="OUT"
          left={set === 'rms' ? r.outRmsL : r.outPeakL}
          right={set === 'rms' ? r.outRmsR : r.outPeakR}
          momentary={modeIndex === 2 ? r.outMomentary : null}
          width={columnWidth}
          height={height}
        />
      </Box>
      <Box
        component="button"
        type="button"
        aria-label="Meter display mode"
        disabled={missing || !mode.param}
        onClick={cycleMode}
        sx={{
          mt: 0.5,
          px: 1.5,
          height: 26,
          minWidth: 72,
          borderRadius: 1,
          border: '1px solid',
          borderColor: 'divider',
          bgcolor: 'transparent',
          color: 'text.primary',
          fontSize: '0.75rem',
          fontFamily: 'inherit',
          cursor: 'pointer',
          touchAction: 'manipulation',
          '&:disabled': { opacity: 0.5 },
        }}
      >
        {MODES[modeIndex]}
      </Box>
    </Box>
  );
}
