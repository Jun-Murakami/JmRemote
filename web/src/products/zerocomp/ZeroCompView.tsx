import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import { type ReactNode, useMemo } from 'react';
import {
  ControlScreen,
  enumIndex,
  enumNorm,
  isOn,
  type LevelFrame,
  type MeterReader,
  useActiveInstance,
  useLevelFieldIndex,
  useParam,
  ZERO_METER_BARS_TOP,
  ZERO_METERING_MODES,
  ZERO_THIN_BAR,
  ZeroIoMeterBlock,
  ZeroThinGrOut,
  ZeroWaveformView,
  zeroIoReaders,
  zeroWaveformFields,
} from '../../core';
import { AttackRow, KneeRow, ModeRow, ReleaseRow, ScFilterRow } from './ControlRows';
import { CurveGraph } from './CurveGraph';
import {
  autoMakeupDb,
  formatDb,
  formatRatio,
  KNEE,
  OUTPUT,
  OUTPUT_MARKS,
  parseNumber,
  RATIO,
  RATIO_MARKS,
  THRESHOLD,
  THRESHOLD_MARKS,
} from './params';
import {
  FADER_COLUMN,
  GAP,
  PORTRAIT_CAPTION,
  PORTRAIT_VISUAL_EXTRA,
  portraitRows,
} from './portraitRows';
import { Caption, Fader, TopBar, useSize, useViewportHeight } from './viewParts';

// ZeroComp on the phone. Landscape (and anything 600 px or wider): the plugin window (App.tsx) as
// is: THRESHOLD and RATIO faders, the curve and the meters (or the waveform with thin GR / OUT),
// the OUTPUT fader, then the controls in two columns. Portrait rebuilds it for the narrow screen:
// row 1 THRESHOLD, RATIO and the curve (or waveform); row 2 the meters and OUTPUT; then every
// horizontal control in one column. The two rows take the height the screen leaves, half each
// (portraitRows.ts).

const WIDE_LAYOUT = 600;
/** ZeroComp's waveform: -60..0 dB with -24 dB at half height, the Threshold fader's marks. */
const WAVEFORM_SCALE = { minDb: -60, maxDb: 0, midDb: -24 };
const WAVEFORM_GRID = [-6, -12, -24, -40] as const;
const WAVEFORM_LABELS = [0, -6, -12, -24, -40, -60] as const;

/**
 * What the curve and the waveform draw from. Each fader below follows its own parameter only, so
 * moving one fader re-renders that fader and the curve, not the other faders.
 */
function useCurveParams() {
  const threshold = useParam('THRESHOLD');
  const ratio = useParam('RATIO');
  const knee = useParam('KNEE_DB');
  const makeup = useParam('AUTO_MAKEUP');
  const thresholdDb = THRESHOLD.fromNorm(threshold.param?.value ?? 1);
  const ratioValue = RATIO.fromNorm(ratio.param?.value ?? 0);
  const kneeDb = KNEE.fromNorm(knee.param?.value ?? 0.25);
  const makeupOn = isOn(makeup.param?.value ?? 0);
  return { makeup, thresholdDb, ratioValue, kneeDb, makeupOn };
}

function ThresholdFader({ height }: { height: number }) {
  const threshold = useParam('THRESHOLD');
  const thresholdDb = THRESHOLD.fromNorm(threshold.param?.value ?? 1);
  return (
    <Fader
      title="THRESHOLD"
      control={threshold}
      marks={THRESHOLD_MARKS}
      defaultPosition={1}
      valueText={formatDb(thresholdDb)}
      parseValue={(t) => {
        const v = parseNumber(t, true);
        return v === null ? null : THRESHOLD.toNorm(v);
      }}
      height={height}
    />
  );
}

function RatioFader({ height }: { height: number }) {
  const ratio = useParam('RATIO');
  const ratioValue = RATIO.fromNorm(ratio.param?.value ?? 0);
  return (
    <Fader
      title="RATIO"
      control={ratio}
      marks={RATIO_MARKS}
      inverted
      defaultPosition={1}
      valueText={`${formatRatio(ratioValue)}:1`}
      parseValue={(t) => {
        const v = parseNumber(t.split(':')[0] ?? t);
        return v === null ? null : 1 - RATIO.toNorm(v);
      }}
      height={height}
    />
  );
}

function OutputFader({ height }: { height: number }) {
  const output = useParam('OUTPUT_GAIN');
  const outputDb = OUTPUT.fromNorm(output.param?.value ?? 0.5);
  return (
    <Fader
      title="OUTPUT"
      control={output}
      marks={OUTPUT_MARKS}
      defaultPosition={0.5}
      valueText={formatDb(outputDb)}
      parseValue={(t) => {
        const v = parseNumber(t);
        return v === null ? null : OUTPUT.toNorm(v);
      }}
      height={height}
    />
  );
}

/** The curve (Metering) or the waveform (Waveform) with its caption, and the Makeup button. */
function Visual({
  waveform,
  width,
  height,
  inputReader,
  captionHeight = ZERO_METER_BARS_TOP,
}: {
  waveform: boolean;
  width: number;
  height: number;
  inputReader: MeterReader;
  /** The caption's row (default: the drawing lines up with the meters' bars). */
  captionHeight?: number;
}) {
  const { missing } = useActiveInstance();
  const { makeup, makeupOn, thresholdDb, ratioValue, kneeDb } = useCurveParams();
  const fields = useLevelFieldIndex();
  const wfFields = useMemo(() => zeroWaveformFields(fields), [fields]);
  const makeupDb = makeupOn ? autoMakeupDb(thresholdDb, ratioValue) : 0;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <Caption height={captionHeight}>{waveform ? 'WAVEFORM' : 'CURVE'}</Caption>
      {waveform ? (
        <ZeroWaveformView
          width={width}
          height={height}
          thresholdDb={thresholdDb}
          fields={wfFields}
          scale={WAVEFORM_SCALE}
          gridDb={WAVEFORM_GRID}
          labelsDb={WAVEFORM_LABELS}
        />
      ) : (
        <CurveGraph
          width={width}
          height={height}
          thresholdDb={thresholdDb}
          ratio={ratioValue}
          kneeDb={kneeDb}
          makeupDb={makeupDb}
          readInput={inputReader}
        />
      )}
      <Box
        component="button"
        type="button"
        aria-pressed={makeupOn}
        aria-label="Auto Makeup"
        disabled={missing || !makeup.param}
        onClick={() => makeup.commit(makeupOn ? 0 : 1)}
        sx={{
          mt: 1,
          px: 1.5,
          height: 26,
          minWidth: 120,
          borderRadius: 1,
          border: '1px solid',
          borderColor: makeupOn ? 'primary.main' : 'divider',
          bgcolor: makeupOn ? 'primary.main' : 'transparent',
          color: makeupOn ? 'background.paper' : 'text.secondary',
          fontFamily: 'inherit',
          fontSize: '0.75rem',
          fontWeight: makeupOn ? 600 : 400,
          cursor: 'pointer',
          touchAction: 'manipulation',
          '&:disabled': { opacity: 0.5 },
        }}
      >
        {makeupOn ? `Makeup  +${makeupDb.toFixed(1)} dB` : 'Makeup'}
      </Box>
    </Box>
  );
}

/** Everything under the header. ZeroStrip shows it for a compressor in its chain. */
export function ZeroCompPanel({
  extraChrome = 0,
}: {
  /** Height (px) of what else is on the screen above this: the faders get that much shorter. */
  extraChrome?: number;
}) {
  const { missing } = useActiveInstance();
  const fields = useLevelFieldIndex();
  const display = useParam('DISPLAY_MODE');
  const metering = useParam('METERING_MODE');
  const sidechain = useParam('SIDECHAIN');
  const [ref, { w: width, h: areaHeight }] = useSize<HTMLDivElement>();
  const viewportHeight = useViewportHeight();

  const waveform = display.param ? enumIndex(display.param.value, 2) === 1 : false;
  const modeCount = ZERO_METERING_MODES.length;
  const modeIndex = metering.param ? enumIndex(metering.param.value, modeCount) : 0;
  const scOn = isOn(sidechain.param?.value ?? 0);
  const readers = useMemo(() => zeroIoReaders(fields), [fields]);
  // The curve's dot: the input level as the meters show it (Momentary in LKFS).
  const inputReader = useMemo<MeterReader>(() => {
    if (modeIndex === 2) return readers.inMomentary;
    const [l, r] =
      modeIndex === 1 ? [readers.inRmsL, readers.inRmsR] : [readers.inPeakL, readers.inPeakR];
    return (levels: LevelFrame) => Math.max(l(levels), r(levels));
  }, [readers, modeIndex]);
  const cycleMode = () => metering.commit(enumNorm((modeIndex + 1) % modeCount, modeCount));
  const meterBlock = (w: number, h: number) => (
    <ZeroIoMeterBlock
      readers={readers}
      modeIndex={modeIndex}
      width={w}
      height={h}
      modeDisabled={missing || !metering.param}
      onCycleMode={cycleMode}
    />
  );

  const wide = width >= WIDE_LAYOUT;
  const portrait = portraitRows(width, areaHeight);
  let body: ReactNode = null;
  if (width > 0 && wide) {
    const centerWidth = width - FADER_COLUMN * 3 - GAP * 3;
    // A phone on its side is low: keep the faders and meters on screen (header, top bar, captions
    //  and value boxes take about 215 px); the controls below scroll.
    const height = Math.max(
      120,
      Math.min(260, Math.round(centerWidth * 0.42), viewportHeight - 215 - extraChrome),
    );
    const curveSize = Math.min(height, Math.round(centerWidth * 0.48));
    body = (
      <Box sx={{ display: 'flex', gap: `${GAP}px`, alignItems: 'flex-start' }}>
        <ThresholdFader height={height} />
        <RatioFader height={height} />
        <Box
          sx={{ flex: 1, minWidth: 0, display: 'flex', gap: `${GAP}px`, justifyContent: 'center' }}
        >
          {waveform ? (
            <>
              <Visual
                waveform
                width={Math.max(60, centerWidth - ZERO_THIN_BAR * 2 - GAP * 2)}
                height={height}
                inputReader={inputReader}
              />
              <ZeroThinGrOut readers={readers} height={height} />
            </>
          ) : (
            <>
              <Visual
                waveform={false}
                width={curveSize}
                height={height}
                inputReader={inputReader}
              />
              {meterBlock(Math.max(120, centerWidth - curveSize - GAP), height)}
            </>
          )}
        </Box>
        <OutputFader height={height} />
      </Box>
    );
  } else if (width > 0) {
    const { visualWidth, meterWidth, rail1, rail2 } = portrait;
    body = (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: `${GAP}px` }}>
        <Box sx={{ display: 'flex', gap: `${GAP}px`, alignItems: 'flex-start' }}>
          <ThresholdFader height={rail1} />
          <RatioFader height={rail1} />
          <Visual
            waveform={waveform}
            width={visualWidth}
            height={rail1 + PORTRAIT_VISUAL_EXTRA}
            inputReader={inputReader}
            captionHeight={PORTRAIT_CAPTION}
          />
        </Box>
        <Box sx={{ display: 'flex', gap: `${GAP}px`, alignItems: 'flex-start' }}>
          <Box sx={{ flex: 1, minWidth: 0, display: 'flex', justifyContent: 'center' }}>
            {meterBlock(meterWidth, rail2)}
          </Box>
          <OutputFader height={rail2} />
        </Box>
      </Box>
    );
  }

  return (
    <Box
      sx={{
        flex: 1,
        minHeight: 0,
        overflowY: 'auto',
        overscrollBehavior: 'contain',
        scrollbarWidth: 'none',
        '&::-webkit-scrollbar': { display: 'none' },
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <Paper
        elevation={2}
        sx={{
          p: 1.5,
          flex: wide ? '0 0 auto' : '1 0 auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 1.5,
        }}
      >
        <TopBar />
        {/* Portrait: the height the screen leaves, whatever the rows in it take now. */}
        <Box
          ref={ref}
          sx={{ flex: wide ? '0 0 auto' : '1 1 0' }}
          style={{ minHeight: wide ? undefined : portrait.minHeight }}
        >
          {body}
        </Box>
        <Box
          sx={{
            borderTop: 1,
            borderColor: 'divider',
            pt: 1,
            display: 'grid',
            gridTemplateColumns: wide ? '1fr 1fr' : '1fr',
            columnGap: 3,
          }}
        >
          {wide ? (
            <>
              <Box>
                {scOn && <ScFilterRow kind="hpf" />}
                <KneeRow />
                <ModeRow />
              </Box>
              <Box>
                {scOn && <ScFilterRow kind="lpf" />}
                <AttackRow />
                <ReleaseRow />
              </Box>
            </>
          ) : (
            <>
              {scOn && <ScFilterRow kind="hpf" />}
              {scOn && <ScFilterRow kind="lpf" />}
              <KneeRow />
              <ModeRow />
              <AttackRow />
              <ReleaseRow />
            </>
          )}
        </Box>
      </Paper>
    </Box>
  );
}

export function ZeroCompView() {
  return (
    <ControlScreen title="ZeroComp">
      <ZeroCompPanel />
    </ControlScreen>
  );
}
