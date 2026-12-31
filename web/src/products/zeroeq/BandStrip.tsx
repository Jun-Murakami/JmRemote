import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Typography from '@mui/material/Typography';
import { memo, useEffect, useMemo, useRef } from 'react';
import {
  type FaderMark,
  isOn,
  type ParamControl,
  useActiveInstance,
  useLevelFieldIndex,
  useParam,
  ZERO_FADER_RAIL_TOP,
  ZERO_KNOB_SUFFIX_CLASS,
  ZERO_KNOB_VALUE_BOX_H,
  ZERO_KNOB_VALUE_GAP,
  ZeroKnob,
  ZeroMeterBar,
  ZeroVerticalFader,
  zeroIoReaders,
} from '../../core';
import { monoFontFamily } from '../../design';
import {
  BANDS,
  type BandDef,
  type BandType,
  bandParamId,
  choiceIndex,
  choiceNorm,
  FREQ,
  formatDb,
  formatGain,
  formatHz,
  formatQ,
  GAIN,
  OUTPUT,
  parseHz,
  parseNumber,
  Q,
  SLOPE_VALUES_DB,
} from './bands';

// The plugin's bottom panel (BandControlColumn × 11 + OUTPUT): a fixed header column on the left
// (Gain / Freq / Q), the band columns scrolling sideways in between, and the output meter and
// fader fixed on the right.

const COLUMN_W = 48;
/** A column at least this wide shows 'dB' / 'Hz' beside the values (value box 46 + the unit). */
const UNIT_MIN_COLUMN_W = 58;
const KNOB = 34;
const TOGGLE_H = 24;
const ROW_GAP = 4;
/** How far the next row moves up into the empty bottom of a knob's box (the arc is open there and
 *  ends ~8 px above it). Not all of it: a value must read with the knob under it, not with the one
 *  above. */
const KNOB_BOTTOM_TRIM = 5;
/** What the knob's box takes of its row. */
const KNOB_BOX_H = KNOB - KNOB_BOTTOM_TRIM;
/** Where the knob starts in its row: under its value box. */
const KNOB_TOP = ZERO_KNOB_VALUE_BOX_H + ZERO_KNOB_VALUE_GAP;
/** A knob row: the value box and the knob. */
const KNOB_ROW_H = KNOB_TOP + KNOB_BOX_H;
export const STRIP_HEIGHT = TOGGLE_H + ROW_GAP * 3 + KNOB_ROW_H * 3;
const HEADER_W = 34;
const METER_SCALE = { minDb: -30, maxDb: 0, midDb: -15 };
const METER_MARKS = [0, -3, -6, -9, -12, -18, -24] as const;
const OUTPUT_MARKS: readonly FaderMark[] = [24, 12, 0, -12, -24].map((db) => ({
  pos: OUTPUT.toNorm(db),
  label: db > 0 ? `+${db}` : String(db),
}));

export function FilterIcon({ type, size = 18 }: { type: BandType; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 20 20',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.6,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  };
  const d =
    type === 'HighPass'
      ? 'M 18 5 L 11 5 L 2 22'
      : type === 'LowShelf'
        ? 'M 2 6 L 7 6 L 11 12 L 18 12'
        : type === 'Bell'
          ? 'M 2 13 Q 10 1 18 13'
          : type === 'HighShelf'
            ? 'M 2 12 L 9 12 L 13 6 L 18 6'
            : 'M 2 5 L 9 5 L 18 22';
  return (
    <svg {...common} aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

function knobProps(control: ParamControl) {
  return { onBegin: control.begin, onChange: control.set, onEnd: control.end };
}

/** One band's column. It follows its own five parameters only: moving one band re-renders one
 *  column (memo: the others keep their render). */
/** The column's box: the same object every render (only the selected tint is set apart). */
const COLUMN_SX = {
  // Grow to share the free width evenly; when it runs short they stay at the minimum width and
  // the row scrolls.
  flex: `1 0 ${COLUMN_W}px`,
  minWidth: COLUMN_W,
  // Units beside Gain / Freq only when the column has room for them (the plugin hides them in its
  // compact layout).
  containerType: 'inline-size',
  [`& .${ZERO_KNOB_SUFFIX_CLASS}`]: { display: 'none' },
  [`@container (min-width: ${UNIT_MIN_COLUMN_W}px)`]: {
    [`& .${ZERO_KNOB_SUFFIX_CLASS}`]: { display: 'inline' },
  },
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  gap: `${ROW_GAP}px`,
  borderRadius: 1,
} as const;

interface BandPartProps {
  def: BandDef;
  disabled: boolean;
  /** The band is off: its controls fade. */
  dimmed: boolean;
}

// Each control of a column follows its own parameter: turning one knob re-renders that knob only
// (memo: the column and the other knobs keep their render).

const GainKnob = memo(function GainKnob({ def, disabled, dimmed }: BandPartProps) {
  const control = useParam(bandParamId.gain(def.index));
  const gainDb = GAIN.fromNorm(control.param?.value ?? 0.5);
  return (
    <ZeroKnob
      ariaLabel={`Band ${def.index + 1} gain`}
      position={GAIN.toNorm(gainDb)}
      defaultPosition={GAIN.toNorm(0)}
      color={def.color}
      size={KNOB}
      bottomTrim={KNOB_BOTTOM_TRIM}
      valueText={formatGain(gainDb)}
      suffix="dB"
      parseValue={(t) => {
        const v = parseNumber(t);
        return v === null ? null : GAIN.toNorm(v);
      }}
      disabled={disabled}
      dimmed={dimmed}
      {...knobProps(control)}
    />
  );
});

const FreqKnob = memo(function FreqKnob({ def, disabled, dimmed }: BandPartProps) {
  const control = useParam(bandParamId.freq(def.index));
  const freqHz = FREQ.fromNorm(control.param?.value ?? FREQ.toNorm(def.defaultHz));
  return (
    <ZeroKnob
      ariaLabel={`Band ${def.index + 1} frequency`}
      position={FREQ.toNorm(freqHz)}
      defaultPosition={FREQ.toNorm(def.defaultHz)}
      color={def.color}
      size={KNOB}
      bottomTrim={KNOB_BOTTOM_TRIM}
      valueText={formatHz(freqHz)}
      suffix="Hz"
      parseValue={(t) => {
        const v = parseHz(t);
        return v === null ? null : FREQ.toNorm(v);
      }}
      disabled={disabled}
      dimmed={dimmed}
      {...knobProps(control)}
    />
  );
});

const QKnob = memo(function QKnob({ def, disabled, dimmed }: BandPartProps) {
  const control = useParam(bandParamId.q(def.index));
  const q = Q.fromNorm(control.param?.value ?? Q.toNorm(def.defaultQ));
  return (
    <ZeroKnob
      ariaLabel={`Band ${def.index + 1} Q`}
      position={Q.toNorm(q)}
      defaultPosition={Q.toNorm(def.defaultQ)}
      color={def.color}
      size={KNOB}
      bottomTrim={KNOB_BOTTOM_TRIM}
      valueText={formatQ(q)}
      parseValue={(t) => {
        const v = parseNumber(t);
        return v === null ? null : Q.toNorm(v);
      }}
      disabled={disabled}
      dimmed={dimmed}
      {...knobProps(control)}
    />
  );
});

const SlopeSelect = memo(function SlopeSelect({ def, disabled, dimmed }: BandPartProps) {
  const control = useParam(bandParamId.slope(def.index));
  const slopeIdx = choiceIndex(
    control.param?.value ?? def.defaultSlopeIdx / 5,
    SLOPE_VALUES_DB.length,
  );
  return (
    <Box
      sx={{
        height: KNOB_ROW_H,
        display: 'flex',
        alignItems: 'center',
        // Beside the knobs of the row, not their values.
        pt: `${KNOB_TOP}px`,
        opacity: dimmed ? 0.5 : 1,
      }}
    >
      <Box
        component="select"
        aria-label={`Band ${def.index + 1} slope`}
        disabled={disabled}
        value={slopeIdx}
        onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
          control.commit(choiceNorm(Number(e.target.value), SLOPE_VALUES_DB.length))
        }
        sx={{
          width: 42,
          height: 26,
          fontSize: '11px',
          textAlign: 'center',
          color: 'text.primary',
          bgcolor: 'transparent',
          border: `1px solid ${def.color}`,
          borderRadius: '4px',
          appearance: 'none',
          WebkitAppearance: 'none',
          px: '2px',
        }}
      >
        {SLOPE_VALUES_DB.map((db, i) => (
          <option key={db} value={i}>
            {db}p
          </option>
        ))}
      </Box>
    </Box>
  );
});

/** One band's column: its ON switch here (the column follows only ON, for the fading); each knob
 *  follows its own parameter. */
const BandColumn = memo(function BandColumn({
  def,
  selected,
  disabled,
}: {
  def: BandDef;
  selected: boolean;
  disabled: boolean;
}) {
  const onControl = useParam(bandParamId.on(def.index));
  const on = isOn(onControl.param?.value ?? (def.defaultOn ? 1 : 0));
  const dimmed = !on;
  return (
    <Box
      data-band={def.index}
      sx={COLUMN_SX}
      style={selected ? { backgroundColor: 'rgba(255,255,255,0.05)' } : undefined}
    >
      <ButtonBase
        aria-label={`${def.type} ${def.index + 1} ${on ? 'on' : 'off'}`}
        aria-pressed={on}
        disabled={disabled}
        onClick={() => onControl.commit(on ? 0 : 1)}
        sx={{
          width: 28,
          height: TOGGLE_H,
          borderRadius: 1,
          border: '1px solid',
          borderColor: on ? def.color : 'rgba(255,255,255,0.15)',
          bgcolor: on ? def.color : 'transparent',
          color: on ? '#fff' : def.color,
          opacity: on ? 1 : 0.6,
          touchAction: 'manipulation',
        }}
      >
        <FilterIcon type={def.type} size={20} />
      </ButtonBase>
      <GainKnob def={def} disabled={disabled} dimmed={dimmed} />
      <FreqKnob def={def} disabled={disabled} dimmed={dimmed} />
      {def.isSlopeType ? (
        <SlopeSelect def={def} disabled={disabled} dimmed={dimmed} />
      ) : (
        <QKnob def={def} disabled={disabled} dimmed={dimmed} />
      )}
    </Box>
  );
});

const HeaderColumn = memo(function HeaderColumn({ onShowGraph }: { onShowGraph?: () => void }) {
  const label = (text: string) => (
    <Box
      sx={{
        height: KNOB_ROW_H,
        display: 'flex',
        alignItems: 'center',
        // Beside the knobs of the row, not their values.
        pt: `${KNOB_TOP}px`,
      }}
    >
      <Typography sx={{ fontSize: '11px', color: 'text.secondary', lineHeight: 1 }}>
        {text}
      </Typography>
    </Box>
  );
  return (
    <Box
      sx={{
        width: HEADER_W,
        flexShrink: 0,
        display: 'flex',
        flexDirection: 'column',
        gap: `${ROW_GAP}px`,
      }}
    >
      <Box sx={{ height: TOGGLE_H }}>
        {onShowGraph && (
          <ButtonBase
            aria-label="Show the graph"
            onClick={onShowGraph}
            sx={{
              width: HEADER_W - 4,
              height: TOGGLE_H,
              borderRadius: '4px',
              border: '1px solid rgba(255,255,255,0.12)',
              color: 'text.secondary',
              touchAction: 'manipulation',
            }}
          >
            <Box
              component="svg"
              viewBox="0 0 24 24"
              aria-hidden="true"
              sx={{ width: 18, height: 18, fill: 'currentColor' }}
            >
              <path d="M7.41 15.41 12 10.83l4.59 4.58L18 14l-6-6-6 6z" />
            </Box>
          </ButtonBase>
        )}
      </Box>
      {label('Gain')}
      {label('Freq')}
      {label('Q')}
    </Box>
  );
});

/** The band columns between the fixed header and output: scrolls sideways. */
export function BandColumns({
  selected,
  disabled,
  onShowGraph,
}: {
  selected: number | null;
  disabled: boolean;
  /** Set while the graph is not on the screen: draws the button (∧) that brings it back. */
  onShowGraph?: () => void;
}) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  // One justified effect: brings the band touched on the graph into view (DOM scroll, external).
  useEffect(() => {
    if (selected === null) return;
    const el = scrollRef.current?.querySelector<HTMLElement>(`[data-band="${selected}"]`);
    el?.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
  }, [selected]);
  return (
    <Box sx={{ display: 'flex', flex: 1, minWidth: 0 }}>
      <HeaderColumn onShowGraph={onShowGraph} />
      <Box
        ref={scrollRef}
        sx={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          gap: '2px',
          overflowX: 'auto',
          overflowY: 'hidden',
          overscrollBehaviorX: 'contain',
          scrollbarWidth: 'none',
          '&::-webkit-scrollbar': { display: 'none' },
          // Fades at the scrolling edges show there is more.
          maskImage:
            'linear-gradient(90deg, transparent 0, #000 8px, #000 calc(100% - 8px), transparent 100%)',
        }}
      >
        {BANDS.map((def) => (
          <BandColumn
            key={def.index}
            def={def}
            selected={def.index === selected}
            disabled={disabled}
          />
        ))}
      </Box>
    </Box>
  );
}

/** Above and below the bars: room for the scale's labels at the ends. */
export const METER_PAD = 6;

/** The output peak meters (L / R) with the plugin's side scale (OutputMeterWidget). */
export const OutputMeters = memo(function OutputMeters({ height }: { height: number }) {
  const fields = useLevelFieldIndex();
  const readers = useMemo(() => zeroIoReaders(fields), [fields]);
  const dbToTop = (db: number) =>
    height -
    ((Math.max(METER_SCALE.minDb, Math.min(0, db)) - METER_SCALE.minDb) / -METER_SCALE.minDb) *
      height;
  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: '2px', py: `${METER_PAD}px` }}>
      <ZeroMeterBar
        read={readers.outPeakL}
        scale={METER_SCALE}
        marks={METER_MARKS}
        width={9}
        height={height}
      />
      <ZeroMeterBar
        read={readers.outPeakR}
        scale={METER_SCALE}
        marks={METER_MARKS}
        width={9}
        height={height}
      />
      <Box sx={{ position: 'relative', width: 22, height, ml: '2px' }}>
        {METER_MARKS.map((db) => (
          <Typography
            key={db}
            component="span"
            sx={{
              position: 'absolute',
              left: 0,
              top: dbToTop(db),
              transform: 'translateY(-50%)',
              fontFamily: monoFontFamily,
              fontSize: '9px',
              lineHeight: 1,
              color: '#e0e0e0',
              userSelect: 'none',
            }}
          >
            {db}
          </Typography>
        ))}
      </Box>
    </Box>
  );
});

/** The title and a small gap to the value box under it. */
const OUTPUT_TITLE_H = 14;
/** From the top of OutputFader to its rail: a meter beside it lines up with the rail. */
export const OUTPUT_RAIL_TOP = OUTPUT_TITLE_H + ZERO_FADER_RAIL_TOP;

/** The OUTPUT fader (follows its own parameter: moving it re-renders nothing else). */
export function OutputFader({ height }: { height: number }) {
  const { missing } = useActiveInstance();
  const control = useParam('OUTPUT_GAIN');
  const outputDb = OUTPUT.fromNorm(control.param?.value ?? 0.5);
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <Typography
        sx={{
          fontSize: '0.75rem',
          fontWeight: 600,
          color: 'primary.main',
          lineHeight: 1,
          height: OUTPUT_TITLE_H,
        }}
      >
        OUTPUT
      </Typography>
      <ZeroVerticalFader
        ariaLabel="OUTPUT"
        position={control.param?.value ?? 0.5}
        defaultPosition={OUTPUT.toNorm(0)}
        marks={OUTPUT_MARKS}
        valueText={formatDb(outputDb)}
        parseValue={(t) => {
          const v = parseNumber(t);
          return v === null ? null : OUTPUT.toNorm(v);
        }}
        height={height}
        disabled={missing || control.param === undefined}
        onBegin={control.begin}
        onChange={control.set}
        onEnd={control.end}
      />
    </Box>
  );
}
