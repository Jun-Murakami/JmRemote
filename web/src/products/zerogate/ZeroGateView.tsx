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
import { Segmented } from '../zerocomp/ControlRows';
import { formatDb, parseNumber } from '../zerocomp/params';
import {
  FADER_COLUMN,
  GAP,
  PORTRAIT_CAPTION,
  PORTRAIT_VISUAL_EXTRA,
  portraitRows,
} from '../zerocomp/portraitRows';
import { Caption, Fader, TopBar, useSize, useViewportHeight } from '../zerocomp/viewParts';
import {
  AttackRow,
  FilterRow,
  HoldRow,
  HysteresisRow,
  KneeRow,
  RangeRow,
  ReleaseRow,
} from './ControlRows';
import { CurveGraph } from './CurveGraph';
import {
  formatRatio,
  formatThreshold,
  HYSTERESIS,
  KNEE,
  LEVEL_SCALE,
  METER_RANGE,
  MODES,
  OUTPUT,
  OUTPUT_MARKS,
  parseRatio,
  parseThreshold,
  RANGE,
  RATIO,
  RATIO_DEFAULT,
  RATIO_MARKS,
  THRESHOLD,
  THRESHOLD_MARKS,
} from './params';

// ZeroGate on the phone, laid out like ZeroComp (their windows have the same layout). Landscape
// (and anything 600 px or wider): the plugin window (App.tsx) as is: THRESHOLD and RATIO faders,
// the curve and the meters (or the waveform with thin GR / OUT), the OUTPUT fader, then the
// controls in two columns. Portrait: row 1 THRESHOLD, RATIO and the curve (or waveform); row 2 the
// meters and OUTPUT; then every horizontal control in one column. Gate / Duck and Listen are under
// the curve, as in the plugin.

const WIDE_LAYOUT = 600;
/** Between the thin GR and OUT bars: "-37.9" and "-12.4" side by side. */
const THIN_GAP = 12;
const WAVEFORM_GRID = [-12, -24, -40, -60] as const;
const WAVEFORM_LABELS = [0, -12, -24, -40, -60, -80] as const;

function ThresholdFader({ height }: { height: number }) {
  const threshold = useParam('THRESHOLD');
  return (
    <Fader
      title="THRESHOLD"
      control={threshold}
      marks={THRESHOLD_MARKS}
      defaultPosition={0}
      valueText={formatThreshold(THRESHOLD.fromNorm(threshold.param?.value ?? 0))}
      parseValue={(t) => {
        const v = parseThreshold(t);
        return v === null ? null : THRESHOLD.toNorm(v);
      }}
      height={height}
    />
  );
}

function RatioFader({ height }: { height: number }) {
  const ratio = useParam('RATIO');
  return (
    <Fader
      title="RATIO"
      control={ratio}
      marks={RATIO_MARKS}
      inverted
      defaultPosition={1 - RATIO.toNorm(RATIO_DEFAULT)}
      valueText={`${formatRatio(RATIO.fromNorm(ratio.param?.value ?? 0))}:1`}
      parseValue={(t) => {
        const v = parseRatio(t);
        return v === null ? null : 1 - RATIO.toNorm(v);
      }}
      height={height}
    />
  );
}

function OutputFader({ height }: { height: number }) {
  const output = useParam('OUTPUT_GAIN');
  return (
    <Fader
      title="OUTPUT"
      control={output}
      marks={OUTPUT_MARKS}
      defaultPosition={0.5}
      valueText={formatDb(OUTPUT.fromNorm(output.param?.value ?? 0.5))}
      parseValue={(t) => {
        const v = parseNumber(t);
        return v === null ? null : OUTPUT.toNorm(v);
      }}
      height={height}
    />
  );
}

/** The waveform follows the threshold only (the curve needs five more parameters). */
function ThresholdWaveform({ width, height }: { width: number; height: number }) {
  const threshold = useParam('THRESHOLD');
  const fields = useLevelFieldIndex();
  const wfFields = useMemo(() => zeroWaveformFields(fields), [fields]);
  return (
    <ZeroWaveformView
      width={width}
      height={height}
      thresholdDb={THRESHOLD.fromNorm(threshold.param?.value ?? 0)}
      fields={wfFields}
      scale={LEVEL_SCALE}
      gridDb={WAVEFORM_GRID}
      labelsDb={WAVEFORM_LABELS}
      gate
    />
  );
}

function Curve({ width, height }: { width: number; height: number }) {
  const fields = useLevelFieldIndex();
  const readDetector = useMemo<MeterReader>(() => {
    const index = fields.detectorDb;
    return (levels: LevelFrame) => {
      const v = index === undefined ? Number.NaN : levels?.[index];
      return v !== undefined && Number.isFinite(v) ? v : LEVEL_SCALE.minDb;
    };
  }, [fields]);
  const value = (control: ReturnType<typeof useParam>, fallback: number) =>
    control.param?.value ?? fallback;
  return (
    <CurveGraph
      width={width}
      height={height}
      duck={isOn(value(useParam('MODE'), 0))}
      thresholdDb={THRESHOLD.fromNorm(value(useParam('THRESHOLD'), 0))}
      ratio={RATIO.fromNorm(value(useParam('RATIO'), 0))}
      rangeDb={RANGE.fromNorm(value(useParam('RANGE_DB'), 0.5))}
      hysteresisDb={HYSTERESIS.fromNorm(value(useParam('HYSTERESIS_DB'), 0.25))}
      kneeDb={KNEE.fromNorm(value(useParam('KNEE_DB'), 0.25))}
      readDetector={readDetector}
    />
  );
}

/** Gate / Duck, and Listen while Side-Chain is on (it does nothing otherwise). */
function ModeAndListen() {
  const { missing } = useActiveInstance();
  const mode = useParam('MODE');
  const sidechain = useParam('SIDECHAIN');
  const listen = useParam('SC_LISTEN');
  const listenOn = isOn(listen.param?.value ?? 0);
  return (
    <Box sx={{ mt: 1, display: 'flex', gap: 1, justifyContent: 'center' }}>
      <Segmented
        options={MODES}
        selected={mode.param ? enumIndex(mode.param.value, MODES.length) : 0}
        disabled={missing || !mode.param}
        ariaLabel="Mode"
        height={24}
        onSelect={(i) => mode.commit(enumNorm(i, MODES.length))}
      />
      {isOn(sidechain.param?.value ?? 0) && (
        <Box
          component="button"
          type="button"
          aria-pressed={listenOn}
          disabled={missing || !listen.param}
          onClick={() => listen.commit(listenOn ? 0 : 1)}
          sx={{
            px: 1.25,
            height: 26,
            borderRadius: 1,
            border: '1px solid',
            borderColor: listenOn ? 'warning.main' : 'divider',
            bgcolor: listenOn ? 'warning.main' : 'transparent',
            color: listenOn ? 'background.paper' : 'text.secondary',
            fontFamily: 'inherit',
            fontSize: '0.78rem',
            fontWeight: listenOn ? 600 : 400,
            cursor: 'pointer',
            touchAction: 'manipulation',
            '&:disabled': { opacity: 0.5 },
          }}
        >
          Listen
        </Box>
      )}
    </Box>
  );
}

/** The curve (Metering) or the waveform (Waveform) with its caption, and the buttons under it. */
function Visual({
  waveform,
  width,
  height,
  captionHeight = ZERO_METER_BARS_TOP,
}: {
  waveform: boolean;
  width: number;
  height: number;
  /** The caption's row (default: the drawing lines up with the meters' bars). */
  captionHeight?: number;
}) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <Caption height={captionHeight}>{waveform ? 'WAVEFORM' : 'CURVE'}</Caption>
      {waveform ? (
        <ThresholdWaveform width={width} height={height} />
      ) : (
        <Curve width={width} height={height} />
      )}
      <ModeAndListen />
    </Box>
  );
}

/** Everything under the header. ZeroStrip shows it for a gate in its chain. */
export function ZeroGatePanel({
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
  const readers = useMemo(() => zeroIoReaders(fields, METER_RANGE), [fields]);
  const meterBlock = (w: number, h: number) => (
    <ZeroIoMeterBlock
      readers={readers}
      range={METER_RANGE}
      modeIndex={modeIndex}
      width={w}
      height={h}
      modeDisabled={missing || !metering.param}
      onCycleMode={() => metering.commit(enumNorm((modeIndex + 1) % modeCount, modeCount))}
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
    const curveSize = Math.max(170, Math.min(height, Math.round(centerWidth * 0.48)));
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
                width={Math.max(60, centerWidth - ZERO_THIN_BAR * 2 - THIN_GAP - GAP)}
                height={height}
              />
              <ZeroThinGrOut readers={readers} range={METER_RANGE} height={height} gap={THIN_GAP} />
            </>
          ) : (
            <>
              <Visual waveform={false} width={curveSize} height={height} />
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
          {!wide && scOn && <FilterRow kind="hpf" />}
          {!wide && scOn && <FilterRow kind="lpf" />}
          {/* The amounts on the left, the times on the right; one column in portrait. */}
          <Box>
            {wide && scOn && <FilterRow kind="hpf" />}
            <RangeRow />
            <HysteresisRow />
            <KneeRow />
          </Box>
          <Box>
            {wide && scOn && <FilterRow kind="lpf" />}
            <AttackRow />
            <HoldRow />
            <ReleaseRow />
          </Box>
        </Box>
      </Paper>
    </Box>
  );
}

export function ZeroGateView() {
  return (
    <ControlScreen title="ZeroGate">
      <ZeroGatePanel />
    </ControlScreen>
  );
}
