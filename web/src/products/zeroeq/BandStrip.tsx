import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useRef } from 'react';
import {
  type FaderMark,
  type ParamControl,
  useActiveInstance,
  useLevelFieldIndex,
  ZERO_KNOB_SUFFIX_CLASS,
  ZERO_KNOB_VALUE_BOX_H,
  ZeroKnob,
  ZeroMeterBar,
  ZeroVerticalFader,
  zeroIoReaders,
} from '../../core';
import { monoFontFamily } from '../../design';
import {
  type BandType,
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
import type { BandState } from './useBands';

// The plugin's bottom panel (BandControlColumn × 11 + OUTPUT): a fixed header column on the left
// (Gain / Freq / Q), the band columns scrolling sideways in between, and the output meter and
// fader fixed on the right.

const COLUMN_W = 48;
/** A column at least this wide shows 'dB' / 'Hz' beside the values (value box 46 + the unit). */
const UNIT_MIN_COLUMN_W = 58;
const KNOB = 34;
const TOGGLE_H = 24;
const ROW_GAP = 4;
/** A knob row: the knob, a 1 px gap and its value box. */
const KNOB_ROW_H = KNOB + 1 + ZERO_KNOB_VALUE_BOX_H;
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

function BandColumn({
  band,
  selected,
  disabled,
}: {
  band: BandState;
  selected: boolean;
  disabled: boolean;
}) {
  const { def, on, gainDb, freqHz, q, slopeIdx, controls } = band;
  const dimmed = !on;
  return (
    <Box
      data-band={def.index}
      sx={{
        // Grow to share the free width evenly; when it runs short they stay at the minimum
        // width and the row scrolls.
        flex: `1 0 ${COLUMN_W}px`,
        minWidth: COLUMN_W,
        // Units beside Gain / Freq only when the column has room for them (the plugin hides
        // them in its compact layout).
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
        bgcolor: selected ? 'rgba(255,255,255,0.05)' : 'transparent',
      }}
    >
      <ButtonBase
        aria-label={`${def.type} ${def.index + 1} ${on ? 'on' : 'off'}`}
        aria-pressed={on}
        disabled={disabled}
        onClick={() => controls.on.commit(on ? 0 : 1)}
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
      <ZeroKnob
        ariaLabel={`Band ${def.index + 1} gain`}
        position={GAIN.toNorm(gainDb)}
        defaultPosition={GAIN.toNorm(0)}
        color={def.color}
        size={KNOB}
        valueText={formatGain(gainDb)}
        suffix="dB"
        parseValue={(t) => {
          const v = parseNumber(t);
          return v === null ? null : GAIN.toNorm(v);
        }}
        disabled={disabled}
        dimmed={dimmed}
        {...knobProps(controls.gain)}
      />
      <ZeroKnob
        ariaLabel={`Band ${def.index + 1} frequency`}
        position={FREQ.toNorm(freqHz)}
        defaultPosition={FREQ.toNorm(def.defaultHz)}
        color={def.color}
        size={KNOB}
        valueText={formatHz(freqHz)}
        suffix="Hz"
        parseValue={(t) => {
          const v = parseHz(t);
          return v === null ? null : FREQ.toNorm(v);
        }}
        disabled={disabled}
        dimmed={dimmed}
        {...knobProps(controls.freq)}
      />
      {def.isSlopeType ? (
        <Box
          sx={{
            height: KNOB_ROW_H,
            display: 'flex',
            alignItems: 'flex-start',
            pt: `${(KNOB - 26) / 2}px`,
            opacity: dimmed ? 0.5 : 1,
          }}
        >
          <Box
            component="select"
            aria-label={`Band ${def.index + 1} slope`}
            disabled={disabled}
            value={slopeIdx}
            onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
              controls.slope.commit(choiceNorm(Number(e.target.value), SLOPE_VALUES_DB.length))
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
      ) : (
        <ZeroKnob
          ariaLabel={`Band ${def.index + 1} Q`}
          position={Q.toNorm(q)}
          defaultPosition={Q.toNorm(def.defaultQ)}
          color={def.color}
          size={KNOB}
          valueText={formatQ(q)}
          parseValue={(t) => {
            const v = parseNumber(t);
            return v === null ? null : Q.toNorm(v);
          }}
          disabled={disabled}
          dimmed={dimmed}
          {...knobProps(controls.q)}
        />
      )}
    </Box>
  );
}

function HeaderColumn() {
  const label = (text: string) => (
    <Box
      sx={{
        height: KNOB_ROW_H,
        display: 'flex',
        alignItems: 'flex-start',
        pt: `${KNOB / 2 - 7}px`,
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
      <Box sx={{ height: TOGGLE_H }} />
      {label('Gain')}
      {label('Freq')}
      {label('Q')}
    </Box>
  );
}

/** The band columns between the fixed header and output: scrolls sideways. */
export function BandColumns({
  bands,
  selected,
  disabled,
}: {
  bands: readonly BandState[];
  selected: number | null;
  disabled: boolean;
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
      <HeaderColumn />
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
        {bands.map((b) => (
          <BandColumn
            key={b.def.index}
            band={b}
            selected={b.def.index === selected}
            disabled={disabled}
          />
        ))}
      </Box>
    </Box>
  );
}

/** The output peak meters (L / R) with the plugin's side scale (OutputMeterWidget). */
export function OutputMeters({ height }: { height: number }) {
  const fields = useLevelFieldIndex();
  const readers = useMemo(() => zeroIoReaders(fields), [fields]);
  const dbToTop = (db: number) =>
    height -
    ((Math.max(METER_SCALE.minDb, Math.min(0, db)) - METER_SCALE.minDb) / -METER_SCALE.minDb) *
      height;
  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: '2px', py: '6px' }}>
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
}

export function OutputFader({
  control,
  outputDb,
  height,
}: {
  control: ParamControl;
  outputDb: number;
  height: number;
}) {
  const { missing } = useActiveInstance();
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <Typography
        sx={{ fontSize: '0.75rem', fontWeight: 600, color: 'primary.main', lineHeight: 1.2 }}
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
