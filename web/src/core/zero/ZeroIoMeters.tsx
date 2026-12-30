import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { formatMeterDb, type MeterScale } from './meterScale';
import type { LevelFrame } from './meterTicker';
import { type MeterReader, useMeterHoldText } from './useMeterHold';
import type { WaveformFields } from './waveformRing';
import { GR_METER_MARKS, GR_METER_MAX_DB, ZeroGainReductionBar } from './ZeroGainReductionBar';
import { type MeterBarStops, ZeroMeterBar } from './ZeroMeterBar';

// The input / gain reduction / output meters of ZeroLimit, ZeroComp and ZeroGate (VUMeter.tsx in
// the plugins: the same bars and read-outs; ZeroGate has a wider range). Readers come from the
// level fields the plugins send under the same names (inPeakL .. grDb); the views decide the
// layout around them.

/** Level bars: -30..0 dB, linear (the plugin's MIN_DB and -15 dB at half height). */
const LEVEL_SCALE: MeterScale = { minDb: -30, maxDb: 0, midDb: -15 };
const LEVEL_MARKS = [-3, -6, -9, -12, -18, -24] as const;

/** What the Peak / RMS bars and the GR bar cover. Keep one per product (module level). */
export interface ZeroMeterRange {
  level: MeterScale;
  levelMarks: readonly number[];
  levelStops?: MeterBarStops;
  /** Gain reduction at the bottom of the GR bar, and its marks. */
  grMaxDb: number;
  grMarks: readonly number[];
}

/** ZeroLimit and ZeroComp: 30 dB. */
const ZERO_METER_RANGE: ZeroMeterRange = {
  level: LEVEL_SCALE,
  levelMarks: LEVEL_MARKS,
  grMaxDb: GR_METER_MAX_DB,
  grMarks: GR_METER_MARKS,
};
/** Momentary bars: -60..0 LKFS on the same curve. */
const LKFS_SCALE: MeterScale = { minDb: -60, maxDb: 0, midDb: -30 };
const LKFS_MARKS = [0, -6, -12, -18, -24, -30, -40, -50, -60] as const;
export const ZERO_METERING_MODES = ['Peak', 'RMS', 'Momentary'] as const;
/** Label rows at the top, as the plugin's 36 px header. */
const HEADER_H = 36;
/** Hold read-out row between the labels and the bars. */
const HOLD_H = 14;
/** From the top of a meter to its bars: what stands beside the meters (fader rails, the waveform)
 *  starts here to line up with them. */
export const ZERO_METER_BARS_TOP = HEADER_H + HOLD_H;
const GAP = 2;
const GR_WIDE = 40;
export const ZERO_THIN_BAR = 18;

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
        position: 'relative',
        height: HOLD_H,
        display: 'flex',
        gap: `${GAP}px`,
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
        touchAction: 'manipulation',
        // The row is low for a finger: a tap on the labels right above it counts too.
        '&::before': { content: '""', position: 'absolute', inset: '-12px 0 0' },
      }}
    >
      {children}
    </Box>
  );
}

/** A hold read-out: its text is written by useMeterHoldText (no React render per change). */
function HoldText({
  textRef,
  width,
}: {
  textRef: (el: HTMLElement | null) => void;
  width: number;
}) {
  return (
    <Typography
      ref={textRef}
      variant="caption"
      sx={{ fontSize: '10px', lineHeight: 1, width, textAlign: 'center', whiteSpace: 'nowrap' }}
    />
  );
}

const lkfsText = (db: number) => formatMeterDb(db, LKFS_SCALE.minDb);
const grText = (db: number) => `-${Math.max(0, db).toFixed(1)}`;

/**
 * IN or OUT: L / R bars (Peak or RMS) or one LKFS bar (Momentary), with hold read-outs. Keyed by
 * the metering mode, so switching modes starts the holds afresh (as the plugin does).
 */
function LevelColumn({
  title,
  left,
  right,
  momentary,
  range,
  width,
  height,
}: {
  title: string;
  left: MeterReader;
  right: MeterReader;
  momentary: MeterReader | null;
  range: ZeroMeterRange;
  width: number;
  height: number;
}) {
  const barWidth = Math.max(4, Math.floor((width - GAP) / 2));
  const floorDb = range.level.minDb;
  const levelText = (db: number) => formatMeterDb(db, floorDb);
  const holdL = useMeterHoldText(
    momentary ?? left,
    momentary ? LKFS_SCALE.minDb : floorDb,
    momentary ? lkfsText : levelText,
  );
  const holdR = useMeterHoldText(right, floorDb, levelText);
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width }}>
      <Box
        sx={{
          height: HEADER_H,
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
      <HoldButton
        label={`Reset ${title} hold`}
        onReset={() => {
          holdL.reset();
          holdR.reset();
        }}
      >
        {momentary ? (
          <HoldText textRef={holdL.ref} width={width} />
        ) : (
          <>
            <HoldText textRef={holdL.ref} width={barWidth} />
            <HoldText textRef={holdR.ref} width={barWidth} />
          </>
        )}
      </HoldButton>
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
            scale={range.level}
            marks={range.levelMarks}
            stops={range.levelStops}
            width={barWidth}
            height={height}
          />
          <ZeroMeterBar
            read={right}
            scale={range.level}
            marks={range.levelMarks}
            stops={range.levelStops}
            width={barWidth}
            height={height}
          />
        </Box>
      )}
    </Box>
  );
}

function GrColumn({
  read,
  range,
  width,
  height,
  compact,
}: {
  read: MeterReader;
  range: ZeroMeterRange;
  width: number;
  height: number;
  compact: boolean;
}) {
  const hold = useMeterHoldText(read, 0, grText);
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width }}>
      <Box sx={{ height: HEADER_H, display: 'flex', alignItems: 'flex-end', pb: '3px' }}>
        <HeaderLabel width={width}>GR</HeaderLabel>
      </Box>
      <HoldButton label="Reset gain reduction hold" onReset={hold.reset}>
        <HoldText textRef={hold.ref} width={width} />
      </HoldButton>
      <ZeroGainReductionBar
        read={read}
        width={width}
        height={height}
        compact={compact}
        maxDb={range.grMaxDb}
        marks={range.grMarks}
      />
    </Box>
  );
}

function ThinOutColumn({
  read,
  range,
  height,
}: {
  read: MeterReader;
  range: ZeroMeterRange;
  height: number;
}) {
  const floorDb = range.level.minDb;
  const hold = useMeterHoldText(read, floorDb, (db) => formatMeterDb(db, floorDb));
  return (
    <Box
      sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: ZERO_THIN_BAR }}
    >
      <Box sx={{ height: HEADER_H, display: 'flex', alignItems: 'flex-end', pb: '3px' }}>
        <HeaderLabel width={ZERO_THIN_BAR}>OUT</HeaderLabel>
      </Box>
      <HoldButton label="Reset OUT hold" onReset={hold.reset}>
        <HoldText textRef={hold.ref} width={ZERO_THIN_BAR + 8} />
      </HoldButton>
      <ZeroMeterBar
        read={read}
        scale={range.level}
        marks={range.levelMarks}
        stops={range.levelStops}
        width={ZERO_THIN_BAR}
        height={height}
      />
    </Box>
  );
}

/** The waveform slice fields wfCount, wfPeak0.., wfGr0.. of the level frames, or null. */
export function zeroWaveformFields(
  fields: Readonly<Record<string, number>>,
): WaveformFields | null {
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

export interface ZeroIoReaders {
  inPeakL: MeterReader;
  inPeakR: MeterReader;
  outPeakL: MeterReader;
  outPeakR: MeterReader;
  inRmsL: MeterReader;
  inRmsR: MeterReader;
  outRmsL: MeterReader;
  outRmsR: MeterReader;
  inMomentary: MeterReader;
  outMomentary: MeterReader;
  gr: MeterReader;
  /** max(outPeakL, outPeakR): the thin OUT bar beside a waveform. */
  outMax: MeterReader;
}

/** Readers for the level fields inPeakL .. grDb (missing fields read as the floor). */
export function zeroIoReaders(
  fields: Readonly<Record<string, number>>,
  range: ZeroMeterRange = ZERO_METER_RANGE,
): ZeroIoReaders {
  const floorDb = range.level.minDb;
  const outPeakL = reader(fields.outPeakL, floorDb);
  const outPeakR = reader(fields.outPeakR, floorDb);
  return {
    inPeakL: reader(fields.inPeakL, floorDb),
    inPeakR: reader(fields.inPeakR, floorDb),
    outPeakL,
    outPeakR,
    inRmsL: reader(fields.inRmsL, floorDb),
    inRmsR: reader(fields.inRmsR, floorDb),
    outRmsL: reader(fields.outRmsL, floorDb),
    outRmsR: reader(fields.outRmsR, floorDb),
    inMomentary: reader(fields.inMomentary, LKFS_SCALE.minDb),
    outMomentary: reader(fields.outMomentary, LKFS_SCALE.minDb),
    gr: reader(fields.grDb, 0),
    outMax: maxReader(outPeakL, outPeakR),
  };
}

export interface ZeroIoMeterBlockProps {
  readers: ZeroIoReaders;
  /** METERING_MODE: 0 Peak, 1 RMS, 2 Momentary. */
  modeIndex: number;
  width: number;
  /** Height of the bars. */
  height: number;
  modeDisabled?: boolean;
  /** The bars' range (default: ZeroLimit's and ZeroComp's). */
  range?: ZeroMeterRange;
  /** The Peak / RMS / Momentary button under the meters. */
  onCycleMode: () => void;
}

/** IN (L/R), GR and OUT (L/R) with hold read-outs, and the Peak / RMS / Momentary button. */
export function ZeroIoMeterBlock({
  readers: r,
  modeIndex,
  width,
  height,
  modeDisabled = false,
  range = ZERO_METER_RANGE,
  onCycleMode,
}: ZeroIoMeterBlockProps) {
  const grWidth = width < 260 ? 24 : GR_WIDE;
  const columnWidth = Math.max(16, Math.floor((width - grWidth - GAP * 2) / 2));
  const rms = modeIndex === 1;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <Box sx={{ display: 'flex', gap: `${GAP}px`, alignItems: 'flex-start' }}>
        <LevelColumn
          key={`in-${modeIndex}`}
          title="IN"
          left={rms ? r.inRmsL : r.inPeakL}
          right={rms ? r.inRmsR : r.inPeakR}
          momentary={modeIndex === 2 ? r.inMomentary : null}
          range={range}
          width={columnWidth}
          height={height}
        />
        <GrColumn read={r.gr} range={range} width={grWidth} height={height} compact={false} />
        <LevelColumn
          key={`out-${modeIndex}`}
          title="OUT"
          left={rms ? r.outRmsL : r.outPeakL}
          right={rms ? r.outRmsR : r.outPeakR}
          momentary={modeIndex === 2 ? r.outMomentary : null}
          range={range}
          width={columnWidth}
          height={height}
        />
      </Box>
      <Box
        component="button"
        type="button"
        aria-label="Meter display mode"
        disabled={modeDisabled}
        onClick={onCycleMode}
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
        {ZERO_METERING_MODES[modeIndex] ?? 'Peak'}
      </Box>
    </Box>
  );
}

/** Thin GR and OUT bars beside a waveform (2 × ZERO_THIN_BAR wide plus a gap). */
export function ZeroThinGrOut({
  readers,
  height,
  range = ZERO_METER_RANGE,
  gap = GAP,
}: {
  readers: ZeroIoReaders;
  height: number;
  range?: ZeroMeterRange;
  /** Between the bars; wider where both read-outs have two digits most of the time. */
  gap?: number;
}) {
  return (
    <Box sx={{ display: 'flex', gap: `${gap}px`, alignItems: 'flex-start' }}>
      <GrColumn read={readers.gr} range={range} width={ZERO_THIN_BAR} height={height} compact />
      <ThinOutColumn read={readers.outMax} range={range} height={height} />
    </Box>
  );
}
