import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import {
  ControlScreen,
  enumIndex,
  enumNorm,
  type FaderMark,
  isOn,
  type LevelFrame,
  type MeterReader,
  type ParamControl,
  useActiveInstance,
  useLevelFieldIndex,
  useParam,
  ZERO_METER_FOOTER,
  ZERO_METER_HEADER,
  ZERO_METERING_MODES,
  ZERO_THIN_BAR,
  ZeroIoMeterBlock,
  ZeroThinGrOut,
  ZeroVerticalFader,
  ZeroWaveformView,
  zeroIoReaders,
  zeroWaveformFields,
} from '../../core';
import { AttackRow, KneeRow, ModeRow, ReleaseRow, ScFilterRow, Segmented } from './ControlRows';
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

// ZeroComp on the phone. Landscape (and anything 600 px or wider): the plugin window (App.tsx) as
// is: THRESHOLD and RATIO faders, the curve and the meters (or the waveform with thin GR / OUT),
// the OUTPUT fader, then the controls in two columns. Portrait rebuilds it for the narrow screen:
// row 1 THRESHOLD, RATIO and the curve (or waveform); row 2 the meters and OUTPUT; then every
// horizontal control in one column.

const FADER_COLUMN = 60;
const GAP = 8;
const WIDE_LAYOUT = 600;
/** Portrait label rows: fader titles and the curve caption, and the meters' two label lines. */
const PORTRAIT_HEADER = 20;
const PORTRAIT_METER_HEADER = 26;
/** ZeroComp's waveform: -60..0 dB with -24 dB at half height, the Threshold fader's marks. */
const WAVEFORM_SCALE = { minDb: -60, maxDb: 0, midDb: -24 };
const WAVEFORM_GRID = [-6, -12, -24, -40] as const;
const WAVEFORM_LABELS = [0, -6, -12, -24, -40, -60] as const;

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(0);
  // One justified effect: observes the element's width (external system).
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const w = Math.floor(entries[0]?.contentRect.width ?? 0);
      setWidth((prev) => (prev !== w ? w : prev));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width];
}

function useViewportHeight(): number {
  const [h, setH] = useState(() => window.innerHeight);
  // One justified effect: follows the screen height (window resize / rotation, external).
  useEffect(() => {
    const update = () => setH(window.innerHeight);
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return h;
}

function Caption({
  children,
  height = ZERO_METER_HEADER,
}: {
  children: ReactNode;
  height?: number;
}) {
  return (
    <Box
      sx={{
        height,
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
        pb: '3px',
      }}
    >
      <Typography sx={{ fontSize: '9px', lineHeight: 1, fontWeight: 500, color: 'text.secondary' }}>
        {children}
      </Typography>
    </Box>
  );
}

/** A vertical fader with its title (THRESHOLD / RATIO / OUTPUT). */
function Fader({
  title,
  control,
  marks,
  inverted = false,
  defaultPosition,
  valueText,
  parseValue,
  height,
  header = ZERO_METER_HEADER,
}: {
  title: string;
  control: ParamControl;
  marks: readonly FaderMark[];
  /** RATIO is drawn upside down (1:1 at the top), as in the plugin. */
  inverted?: boolean;
  defaultPosition: number;
  valueText: string;
  parseValue: (text: string) => number | null;
  height: number;
  /** Height of the title row above the fader. */
  header?: number;
}) {
  const { missing } = useActiveInstance();
  const norm = control.param?.value ?? 0;
  const toNorm = (pos: number) => (inverted ? 1 - pos : pos);
  return (
    <Box
      sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: FADER_COLUMN }}
    >
      <Box sx={{ height: header, display: 'flex', alignItems: 'flex-start' }}>
        <Typography
          sx={{ fontSize: '0.75rem', fontWeight: 600, color: 'primary.main', lineHeight: 1.2 }}
        >
          {title}
        </Typography>
      </Box>
      <ZeroVerticalFader
        ariaLabel={title}
        position={inverted ? 1 - norm : norm}
        defaultPosition={defaultPosition}
        marks={marks}
        valueText={valueText}
        parseValue={parseValue}
        height={height}
        disabled={missing || control.param === undefined}
        onBegin={control.begin}
        onChange={(pos) => control.set(toNorm(pos))}
        onEnd={control.end}
      />
    </Box>
  );
}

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

function ThresholdFader({ height, header }: { height: number; header?: number }) {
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
      header={header}
    />
  );
}

function RatioFader({ height, header }: { height: number; header?: number }) {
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
      header={header}
    />
  );
}

function OutputFader({ height, header }: { height: number; header?: number }) {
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
      header={header}
    />
  );
}

/** The curve (Metering) or the waveform (Waveform) with its caption, and the Makeup button. */
function Visual({
  waveform,
  width,
  height,
  inputReader,
  header = ZERO_METER_HEADER,
}: {
  waveform: boolean;
  width: number;
  height: number;
  inputReader: MeterReader;
  header?: number;
}) {
  const { missing } = useActiveInstance();
  const { makeup, makeupOn, thresholdDb, ratioValue, kneeDb } = useCurveParams();
  const fields = useLevelFieldIndex();
  const wfFields = useMemo(() => zeroWaveformFields(fields), [fields]);
  const makeupDb = makeupOn ? autoMakeupDb(thresholdDb, ratioValue) : 0;
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <Caption height={header}>{waveform ? 'WAVEFORM' : 'CURVE'}</Caption>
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
          mt: `${ZERO_METER_FOOTER / 2}px`,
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

/** Side-Chain Off / On and Display Mode Metering / Waveform. */
function TopBar() {
  const { missing } = useActiveInstance();
  const sidechain = useParam('SIDECHAIN');
  const display = useParam('DISPLAY_MODE');
  const metering = useParam('METERING_MODE');
  const scOn = isOn(sidechain.param?.value ?? 0);
  const waveform = display.param ? enumIndex(display.param.value, 2) === 1 : false;
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 1,
        flexWrap: 'wrap',
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
        <Typography sx={{ fontSize: '0.78rem', fontWeight: 600 }}>Side-Chain</Typography>
        <Segmented
          options={['Off', 'On']}
          selected={scOn ? 1 : 0}
          disabled={missing || !sidechain.param}
          ariaLabel="Side-Chain"
          onSelect={(i) => sidechain.commit(i)}
        />
      </Box>
      <Segmented
        options={['Metering', 'Waveform']}
        selected={waveform ? 1 : 0}
        disabled={missing || !display.param}
        ariaLabel="Display"
        onSelect={(i) => {
          display.commit(enumNorm(i, 2));
          // As the plugin: Waveform keeps the meters on Peak (the thin OUT bar shows peaks).
          if (i === 1) metering.commit(enumNorm(0, ZERO_METERING_MODES.length));
        }}
      />
    </Box>
  );
}

export function ZeroCompView() {
  const { missing } = useActiveInstance();
  const fields = useLevelFieldIndex();
  const display = useParam('DISPLAY_MODE');
  const metering = useParam('METERING_MODE');
  const sidechain = useParam('SIDECHAIN');
  const [ref, width] = useWidth<HTMLDivElement>();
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
  const meterBlock = (w: number, h: number, header?: number) => (
    <ZeroIoMeterBlock
      readers={readers}
      modeIndex={modeIndex}
      width={w}
      height={h}
      headerHeight={header}
      modeDisabled={missing || !metering.param}
      onCycleMode={cycleMode}
    />
  );

  const wide = width >= WIDE_LAYOUT;
  let body: ReactNode = null;
  if (width > 0 && wide) {
    const centerWidth = width - FADER_COLUMN * 3 - GAP * 3;
    // A phone on its side is low: keep the faders and meters on screen (header, top bar, captions
    //  and value boxes take about 215 px); the controls below scroll.
    const height = Math.max(
      120,
      Math.min(260, Math.round(centerWidth * 0.42), viewportHeight - 215),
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
    // Portrait keeps both rows short so the controls below stay on screen: about half the
    //  height a square curve would take, and slim label rows.
    const visualWidth = Math.max(120, width - FADER_COLUMN * 2 - GAP * 2);
    const row1Height = Math.max(90, Math.min(130, Math.round(visualWidth * 0.45)));
    const meterWidth = Math.max(140, width - FADER_COLUMN - GAP);
    const row2Height = Math.max(80, Math.min(110, Math.round(meterWidth * 0.32)));
    body = (
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
        <Box sx={{ display: 'flex', gap: `${GAP}px`, alignItems: 'flex-start' }}>
          <ThresholdFader height={row1Height} header={PORTRAIT_HEADER} />
          <RatioFader height={row1Height} header={PORTRAIT_HEADER} />
          <Visual
            waveform={waveform}
            width={visualWidth}
            height={row1Height}
            inputReader={inputReader}
            header={PORTRAIT_HEADER}
          />
        </Box>
        <Box sx={{ display: 'flex', gap: `${GAP}px`, alignItems: 'flex-start' }}>
          <Box sx={{ flex: 1, minWidth: 0, display: 'flex', justifyContent: 'center' }}>
            {meterBlock(meterWidth, row2Height, PORTRAIT_METER_HEADER)}
          </Box>
          <OutputFader height={row2Height} header={PORTRAIT_METER_HEADER} />
        </Box>
      </Box>
    );
  }

  return (
    <ControlScreen title="ZeroComp">
      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          overscrollBehavior: 'contain',
          scrollbarWidth: 'none',
          '&::-webkit-scrollbar': { display: 'none' },
        }}
      >
        <Paper elevation={2} sx={{ p: 1.5, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          <TopBar />
          <Box ref={ref}>{body}</Box>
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
    </ControlScreen>
  );
}
