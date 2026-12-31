import Box from '@mui/material/Box';
import { useEffect, useState } from 'react';
import {
  subscribeMeterFrames,
  useActiveInstance,
  useLevelFieldIndex,
  useParam,
  ZeroKnob,
} from '../../core';
import { monoFontFamily, zeroColors, zeroControlColors } from '../../design';
import { parseLevelInput } from '../tinyvu/RefLevelControl';
import { VU_BASE_HEIGHT, VU_BASE_WIDTH, VuDial } from '../tinyvu/VuDial';

// What follows the five slots: the output gain (a small knob with its number) and TinyVU's meter
// of the plugin's final output, L | R (one dial on a mono bus), with the level that reads 0 VU.

export const OUTPUT_H = 50;
const KNOB_W = 52;
const REF_W = 48;
const GAP = 8;
const DIAL_GAP = 4;

const GAIN_MIN = -24;
const GAIN_MAX = 24;
const REF_MIN = -24;
const REF_MAX = 0;

const gainDb = (norm: number) => GAIN_MIN + norm * (GAIN_MAX - GAIN_MIN);
const refDb = (norm: number) => Math.round(REF_MIN + norm * (REF_MAX - REF_MIN));
const refNorm = (db: number) => (db - REF_MIN) / (REF_MAX - REF_MIN);

/** One decimal, a typed value within the range; never "-0.0". */
const formatGain = (db: number) => (Math.abs(db) < 0.05 ? 0 : db).toFixed(1);
function parseGain(text: string): number | null {
  const db = Number.parseFloat(text.replace(',', '.'));
  if (!Number.isFinite(db)) return null;
  return (Math.min(GAIN_MAX, Math.max(GAIN_MIN, db)) - GAIN_MIN) / (GAIN_MAX - GAIN_MIN);
}

/** True once the plugin's meter frames say it runs on a mono bus. */
function useMono(channelsIndex: number | undefined): boolean {
  const [mono, setMono] = useState(false);
  // One justified effect: the shared meter frame loop (external system).
  useEffect(() => {
    if (channelsIndex === undefined) return;
    return subscribeMeterFrames((levels) => {
      if (levels) setMono(levels[channelsIndex] === 1);
    });
  }, [channelsIndex]);
  return mono;
}

function OutputKnob() {
  const { missing } = useActiveInstance();
  const gain = useParam('OUTPUT_GAIN');
  const position = gain.param?.value ?? 0.5;
  return (
    <ZeroKnob
      ariaLabel="Output"
      color={zeroColors.primary}
      position={position}
      defaultPosition={gain.param?.defaultNorm ?? 0.5}
      valueText={formatGain(gainDb(position))}
      parseValue={parseGain}
      size={36}
      valueWidth={40}
      suffix="dB"
      disabled={missing || !gain.param}
      onBegin={gain.begin}
      onChange={gain.set}
      onEnd={gain.end}
    />
  );
}

/** "0 VU = -18 dB": tap the number to type another. */
function VuReference({ value, onCommit }: { value: number; onCommit: (db: number) => void }) {
  const { missing } = useActiveInstance();
  const [typed, setTyped] = useState<string | null>(null);
  const finish = () => {
    const next = typed === null ? null : parseLevelInput(typed, REF_MIN, REF_MAX, 1);
    setTyped(null);
    if (next !== null && next !== value) onCommit(next);
  };
  return (
    <Box
      sx={{
        width: REF_W,
        flexShrink: 0,
        textAlign: 'center',
        fontSize: '10px',
        lineHeight: 1.3,
        color: 'text.secondary',
      }}
    >
      0 VU =
      <Box
        component="input"
        type="text"
        aria-label="0 VU reference level in dBFS"
        readOnly={missing}
        value={typed ?? `${value} dB`}
        onFocus={(e: React.FocusEvent<HTMLInputElement>) => {
          if (missing) return;
          setTyped(String(value));
          e.currentTarget.select();
        }}
        onChange={(e: React.ChangeEvent<HTMLInputElement>) => setTyped(e.target.value)}
        onBlur={finish}
        onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') setTyped(null);
        }}
        sx={{
          display: 'block',
          boxSizing: 'border-box',
          width: '100%',
          height: 22,
          mt: '2px',
          p: 0,
          fontFamily: monoFontFamily,
          fontSize: '11px',
          textAlign: 'center',
          color: 'text.primary',
          bgcolor: zeroControlColors.valueBox,
          border: `1px solid ${zeroControlColors.faderRailBorder}`,
          borderRadius: '2px',
          outline: 'none',
        }}
      />
    </Box>
  );
}

/** The two dials' size in a section `width` wide. */
export function dialSize(width: number, mono: boolean): { width: number; height: number } {
  const room = Math.max(0, width - KNOB_W - REF_W - GAP * 2);
  const each = mono ? room : (room - DIAL_GAP) / 2;
  const height = Math.min(OUTPUT_H, (each * VU_BASE_HEIGHT) / VU_BASE_WIDTH);
  return {
    width: Math.floor((height * VU_BASE_WIDTH) / VU_BASE_HEIGHT),
    height: Math.floor(height),
  };
}

export function OutputSection({ width }: { width: number }) {
  const fields = useLevelFieldIndex();
  const reference = useParam('VU_REFERENCE');
  const mono = useMono(fields.vuChannels);
  const referenceDb = refDb(reference.param?.value ?? refNorm(-18));
  const dial = { ...dialSize(width, mono), referenceDb, theme: 'dark' as const };
  return (
    <Box
      sx={{
        width,
        height: OUTPUT_H,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}
    >
      <Box sx={{ width: KNOB_W, flexShrink: 0 }}>
        <OutputKnob />
      </Box>
      <Box sx={{ display: 'flex', gap: `${DIAL_GAP}px` }}>
        <VuDial levelIndex={fields.vuL} channelLabel={mono ? undefined : 'L'} {...dial} />
        {!mono && <VuDial levelIndex={fields.vuR} channelLabel="R" {...dial} />}
      </Box>
      <VuReference value={referenceDb} onCommit={(db) => reference.commit(refNorm(db))} />
    </Box>
  );
}
