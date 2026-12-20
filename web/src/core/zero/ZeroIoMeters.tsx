import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { formatMeterDb, type MeterScale } from './meterScale';
import type { LevelFrame } from './meterTicker';
import { type MeterReader, useMeterHoldText } from './useMeterHold';
import type { WaveformFields } from './waveformRing';
import { ZeroGainReductionBar } from './ZeroGainReductionBar';
import { ZeroMeterBar } from './ZeroMeterBar';

// The input / gain reduction / output meters of ZeroLimit and ZeroComp (VUMeter.tsx in both
// plugins: same bars, scales and read-outs). Readers come from the level fields both plugins send
// under the same names (inPeakL .. grDb); the views decide the layout around them.

/** Level bars: -30..0 dB, linear (the plugin's MIN_DB and -15 dB at half height). */
const LEVEL_SCALE: MeterScale = { minDb: -30, maxDb: 0, midDb: -15 };
const LEVEL_MARKS = [-3, -6, -9, -12, -18, -24] as const;
/** Momentary bars: -60..0 LKFS on the same curve. */
const LKFS_SCALE: MeterScale = { minDb: -60, maxDb: 0, midDb: -30 };
const LKFS_MARKS = [0, -6, -12, -18, -24, -30, -40, -50, -60] as const;
export const ZERO_METERING_MODES = ['Peak', 'RMS', 'Momentary'] as const;
/** Header above the bars (labels), as the plugin's 36 px header. */
export const ZERO_METER_HEADER = 36;
/** Hold read-out row under the bars. */
export const ZERO_METER_FOOTER = 16;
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
        height: ZERO_METER_FOOTER,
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

const levelText = (db: number) => formatMeterDb(db, LEVEL_SCALE.minDb);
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
  width,
  height,
  header = ZERO_METER_HEADER,
}: {
  title: string;
  left: MeterReader;
  right: MeterReader;
  momentary: MeterReader | null;
  width: number;
  height: number;
  header?: number;
}) {
  const barWidth = Math.max(4, Math.floor((width - GAP) / 2));
  const holdL = useMeterHoldText(
    momentary ?? left,
    momentary ? LKFS_SCALE.minDb : LEVEL_SCALE.minDb,
    momentary ? lkfsText : levelText,
  );
  const holdR = useMeterHoldText(right, LEVEL_SCALE.minDb, levelText);
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width }}>
      <Box
        sx={{
          height: header,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          alignItems: 'center',
          pt: `${Math.max(0, header - 26)}px`,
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
          <HoldText textRef={holdL.ref} width={width} />
        ) : (
          <>
            <HoldText textRef={holdL.ref} width={barWidth} />
            <HoldText textRef={holdR.ref} width={barWidth} />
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
  header = ZERO_METER_HEADER,
}: {
  read: MeterReader;
  width: number;
  height: number;
  compact: boolean;
  header?: number;
}) {
  const hold = useMeterHoldText(read, 0, grText);
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width }}>
      <Box sx={{ height: header, display: 'flex', alignItems: 'flex-end', pb: '3px' }}>
        <HeaderLabel width={width}>GR</HeaderLabel>
      </Box>
      <ZeroGainReductionBar read={read} width={width} height={height} compact={compact} />
      <HoldButton label="Reset gain reduction hold" onReset={hold.reset}>
        <HoldText textRef={hold.ref} width={width} />
      </HoldButton>
    </Box>
  );
}

function ThinOutColumn({ read, height }: { read: MeterReader; height: number }) {
  const hold = useMeterHoldText(read, LEVEL_SCALE.minDb, levelText);
  return (
    <Box
      sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: ZERO_THIN_BAR }}
    >
      <Box sx={{ height: ZERO_METER_HEADER, display: 'flex', alignItems: 'flex-end', pb: '3px' }}>
        <HeaderLabel width={ZERO_THIN_BAR}>OUT</HeaderLabel>
      </Box>
      <ZeroMeterBar
        read={read}
        scale={LEVEL_SCALE}
        marks={LEVEL_MARKS}
        width={ZERO_THIN_BAR}
        height={height}
      />
      <HoldButton label="Reset OUT hold" onReset={hold.reset}>
        <HoldText textRef={hold.ref} width={ZERO_THIN_BAR + 8} />
      </HoldButton>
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
export function zeroIoReaders(fields: Readonly<Record<string, number>>): ZeroIoReaders {
  const outPeakL = reader(fields.outPeakL, LEVEL_SCALE.minDb);
  const outPeakR = reader(fields.outPeakR, LEVEL_SCALE.minDb);
  return {
    inPeakL: reader(fields.inPeakL, LEVEL_SCALE.minDb),
    inPeakR: reader(fields.inPeakR, LEVEL_SCALE.minDb),
    outPeakL,
    outPeakR,
    inRmsL: reader(fields.inRmsL, LEVEL_SCALE.minDb),
    inRmsR: reader(fields.inRmsR, LEVEL_SCALE.minDb),
    outRmsL: reader(fields.outRmsL, LEVEL_SCALE.minDb),
    outRmsR: reader(fields.outRmsR, LEVEL_SCALE.minDb),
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
  /** The Peak / RMS / Momentary button under the meters. */
  onCycleMode: () => void;
  /** Height of the label rows above the bars (default ZERO_METER_HEADER; 26 is the least). */
  headerHeight?: number;
}

/** IN (L/R), GR and OUT (L/R) with hold read-outs, and the Peak / RMS / Momentary button. */
export function ZeroIoMeterBlock({
  readers: r,
  modeIndex,
  width,
  height,
  modeDisabled = false,
  onCycleMode,
  headerHeight = ZERO_METER_HEADER,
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
          width={columnWidth}
          height={height}
          header={headerHeight}
        />
        <GrColumn
          read={r.gr}
          width={grWidth}
          height={height}
          compact={false}
          header={headerHeight}
        />
        <LevelColumn
          key={`out-${modeIndex}`}
          title="OUT"
          left={rms ? r.outRmsL : r.outPeakL}
          right={rms ? r.outRmsR : r.outPeakR}
          momentary={modeIndex === 2 ? r.outMomentary : null}
          width={columnWidth}
          height={height}
          header={headerHeight}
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
export function ZeroThinGrOut({ readers, height }: { readers: ZeroIoReaders; height: number }) {
  return (
    <Box sx={{ display: 'flex', gap: `${GAP}px`, alignItems: 'flex-start' }}>
      <GrColumn read={readers.gr} width={ZERO_THIN_BAR} height={height} compact />
      <ThinOutColumn read={readers.outMax} height={height} />
    </Box>
  );
}
