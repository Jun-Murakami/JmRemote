import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  enumIndex,
  enumNorm,
  formatMeterDb,
  gainToDb,
  type LevelFrame,
  type MeterReader,
  type MeterScale,
  useActiveInstance,
  useInvokeCommand,
  useLevelFieldIndex,
  useMeterHold,
  useMeterValue,
  useParam,
  ZERO_FADER_RAIL_TOP,
  ZeroMeterBar,
  ZeroMeterScale,
  ZeroVerticalFader,
} from '../../core';
import {
  dbToFaderPos,
  faderPosToDb,
  formatGainDb,
  GAIN_MARKS,
  GAIN_SNAP_POS,
  gainDbFromNorm,
  gainNormFromDb,
  parseGainDb,
} from './curves';

// VUMeter.tsx: -60..0 dB, -24 dB at half height, bars and faders 140 px high, 56 px centre scale.
const SCALE: MeterScale = { minDb: -60, maxDb: 0, midDb: -24 };
const MARKS = [0, -6, -12, -18, -24, -30, -40, -50, -60] as const;
const METER_HEIGHT = 140;
const SCALE_WIDTH = 56;
/** Hold read-out row right above the bars. */
const HOLD_H = 14;
/** The row is low for a finger: a tap in the empty space right above it counts too. */
const HOLD_TAP_ROOM = { content: '""', position: 'absolute', inset: '-12px 0 0' } as const;
/** The centre scale's room above and below for its labels (ZeroMeterScale). */
const SCALE_PAD = 12;
const GAP = 2;
const MODES = ['Peak', 'RMS', 'Momentary'] as const;

/** Reads a level field: linear gain → dB, or a value already in dB/LKFS. Missing field → floor. */
function reader(index: number | undefined, kind: 'gain' | 'db'): MeterReader {
  return (levels: LevelFrame) => {
    if (index === undefined || !levels || index >= levels.length) return SCALE.minDb;
    const v = levels[index];
    return kind === 'gain' ? gainToDb(v, SCALE.minDb) : Number.isFinite(v) ? v : SCALE.minDb;
  };
}

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(0);
  // One justified effect: observes the element's size (external system).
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

function GainFader({ paramId, label }: { paramId: string; label: string }) {
  const { missing } = useActiveInstance();
  const gain = useParam(paramId);
  const db = gainDbFromNorm(gain.param?.value ?? 1, gain.param);
  return (
    <ZeroVerticalFader
      ariaLabel={label}
      position={dbToFaderPos(db)}
      defaultPosition={1}
      marks={GAIN_MARKS}
      valueText={formatGainDb(db)}
      parseValue={(text) => {
        const typed = parseGainDb(text);
        return typed === null ? null : dbToFaderPos(typed);
      }}
      snapBottom={GAIN_SNAP_POS}
      height={METER_HEIGHT}
      disabled={missing || gain.param === undefined}
      onBegin={gain.begin}
      onChange={(pos) => gain.set(gainNormFromDb(faderPosToDb(pos), gain.param))}
      onEnd={gain.end}
    />
  );
}

/** Two bars (L / R) with peak-hold read-outs above them; tap the read-outs to reset the hold. */
function StereoMeter({
  left,
  right,
  barWidth,
}: {
  left: MeterReader;
  right: MeterReader;
  barWidth: number;
}) {
  const holdL = useMeterHold(left, SCALE.minDb);
  const holdR = useMeterHold(right, SCALE.minDb);
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <Box
        component="button"
        type="button"
        aria-label="Reset hold"
        onClick={() => {
          holdL.reset();
          holdR.reset();
        }}
        sx={{
          all: 'unset',
          position: 'relative',
          height: HOLD_H,
          display: 'flex',
          alignItems: 'center',
          gap: `${GAP}px`,
          cursor: 'pointer',
          touchAction: 'manipulation',
          '&::before': HOLD_TAP_ROOM,
        }}
      >
        {[holdL.hold, holdR.hold].map((h, i) => (
          <Typography
            key={i === 0 ? 'L' : 'R'}
            variant="caption"
            sx={{ fontSize: '10px', lineHeight: 1, width: barWidth, textAlign: 'center' }}
          >
            {formatMeterDb(h, SCALE.minDb)}
          </Typography>
        ))}
      </Box>
      <Box sx={{ display: 'flex', gap: `${GAP}px` }}>
        <ZeroMeterBar
          read={left}
          scale={SCALE}
          marks={MARKS}
          width={barWidth}
          height={METER_HEIGHT}
          label="L"
        />
        <ZeroMeterBar
          read={right}
          scale={SCALE}
          marks={MARKS}
          width={barWidth}
          height={METER_HEIGHT}
          label="R"
        />
      </Box>
    </Box>
  );
}

/** One LKFS bar (Momentary mode) with the plugin's momentary hold above it. */
function LoudnessMeter({
  momentary,
  hold,
  width,
  onReset,
}: {
  momentary: MeterReader;
  hold: MeterReader;
  width: number;
  onReset: () => void;
}) {
  const holdValue = useMeterValue(hold, SCALE.minDb);
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <Box
        component="button"
        type="button"
        aria-label="Reset momentary hold"
        onClick={onReset}
        sx={{
          all: 'unset',
          position: 'relative',
          height: HOLD_H,
          display: 'flex',
          alignItems: 'center',
          cursor: 'pointer',
          touchAction: 'manipulation',
          '&::before': HOLD_TAP_ROOM,
        }}
      >
        <Typography variant="caption" sx={{ fontSize: '10px', lineHeight: 1 }}>
          {formatMeterDb(holdValue, SCALE.minDb)}
        </Typography>
      </Box>
      <ZeroMeterBar
        read={momentary}
        scale={SCALE}
        marks={MARKS}
        width={width}
        height={METER_HEIGHT}
        label="LKFS"
      />
    </Box>
  );
}

/**
 * MixCompare's meter block (VUMeter.tsx): HOST gain fader, HOST meter, centre scale with the
 * Peak / RMS / Momentary button, PLAYLIST meter, PLAYLIST gain fader.
 */
export function MeterSection() {
  const { missing } = useActiveInstance();
  const invokeCommand = useInvokeCommand();
  const mode = useParam('METERING_MODE');
  const fields = useLevelFieldIndex();
  const modeIndex = mode.param ? enumIndex(mode.param.value, MODES.length) : 0;

  const readers = useMemo(
    () => ({
      peak: {
        hostL: reader(fields.hostPeakL, 'gain'),
        hostR: reader(fields.hostPeakR, 'gain'),
        listL: reader(fields.playlistPeakL, 'gain'),
        listR: reader(fields.playlistPeakR, 'gain'),
      },
      rms: {
        hostL: reader(fields.hostRmsL, 'gain'),
        hostR: reader(fields.hostRmsR, 'gain'),
        listL: reader(fields.playlistRmsL, 'gain'),
        listR: reader(fields.playlistRmsR, 'gain'),
      },
      momentary: {
        host: reader(fields.hostMomentary, 'db'),
        list: reader(fields.playlistMomentary, 'db'),
        hostHold: reader(fields.hostMomentaryHold, 'db'),
        listHold: reader(fields.playlistMomentaryHold, 'db'),
      },
    }),
    [fields],
  );

  const [centerRef, centerWidth] = useWidth<HTMLDivElement>();
  const barWidth = Math.max(18, Math.floor((centerWidth - SCALE_WIDTH - GAP * 6) / 4));
  const resetMomentary = () =>
    invokeCommand({ command: 'mixcompare.meteringReset', args: { type: 'momentary' } });
  const set = modeIndex === 1 ? readers.rms : readers.peak;

  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: 'auto 1fr auto',
        alignItems: 'flex-start',
        gap: `${GAP}px`,
      }}
    >
      <GainFader paramId="HOST_GAIN" label="Host gain" />
      <Box
        ref={centerRef}
        sx={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'flex-start',
          gap: `${GAP}px`,
          minWidth: 0,
          // The bars line up with the fader rails.
          pt: `${ZERO_FADER_RAIL_TOP - HOLD_H}px`,
        }}
      >
        {modeIndex === 2 ? (
          <LoudnessMeter
            momentary={readers.momentary.host}
            hold={readers.momentary.hostHold}
            width={barWidth * 2 + GAP}
            onReset={resetMomentary}
          />
        ) : (
          <StereoMeter
            key={`host-${modeIndex}`}
            left={set.hostL}
            right={set.hostR}
            barWidth={barWidth}
          />
        )}
        <Box
          sx={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            mt: `${HOLD_H - SCALE_PAD}px`,
          }}
        >
          <ZeroMeterScale
            scale={SCALE}
            marks={MARKS}
            width={SCALE_WIDTH}
            height={METER_HEIGHT}
            pad={SCALE_PAD}
          />
          <Button
            size="small"
            disabled={missing || mode.param === undefined}
            onClick={() => mode.commit(enumNorm((modeIndex + 1) % MODES.length, MODES.length))}
            aria-label="Meter display mode"
            sx={{
              // Up into the scale's room for its last label (SCALE_PAD), right under it.
              mt: '-6px',
              mx: modeIndex === 2 ? -2 : 0,
              minWidth: 'auto',
              px: 1,
              height: 26,
              border: '2px solid',
              borderColor: 'divider',
              color: 'text.primary',
              touchAction: 'manipulation',
            }}
          >
            {MODES[modeIndex]}
          </Button>
        </Box>
        {modeIndex === 2 ? (
          <LoudnessMeter
            momentary={readers.momentary.list}
            hold={readers.momentary.listHold}
            width={barWidth * 2 + GAP}
            onReset={resetMomentary}
          />
        ) : (
          <StereoMeter
            key={`list-${modeIndex}`}
            left={set.listL}
            right={set.listR}
            barWidth={barWidth}
          />
        )}
      </Box>
      <GainFader paramId="PLAYLIST_GAIN" label="Playlist gain" />
    </Box>
  );
}
