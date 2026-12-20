// Synth-80's effect rack and its neighbours on the LCD, shared by Synth-80 FX and the synth's
// editor (both plugins expose the same SLOTn_* / FX_MASTER_BYPASS / PATCH_VOLUME /
// MASTER_VOLUME parameters and send the same fxMeta).
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Typography from '@mui/material/Typography';
import { useMemo, useState } from 'react';
import {
  type MeterBarColors,
  meterUnit,
  type ParamControl,
  parseEntryNumber,
  useInstanceState,
  useLevelFieldIndex,
  useParam,
  ZeroMeterBar,
  zeroIoReaders,
} from '../../core';
import { monoFontFamily } from '../../design';
import { LcdKnob } from './LcdKnob';
import { LCD_INK } from './lcd';
import {
  findType,
  type ParamWrite,
  readFxMeta,
  reorderWrites,
  shiftSelected,
  typeChangeWrites,
  typeIdFromNorm,
} from './meta';
import { controlsById, useSlots } from './useSlots';
import { WhiteFader, type WhiteFaderMark } from './WhiteFader';

const MASTER_MIN_DB = -30;
const METER_SCALE = { minDb: -30, maxDb: 0, midDb: -15 };
const METER_MARKS = [0, -6, -12, -18, -24] as const;

/** VOLUME's top and the dB marks beside it: Synth-80 (and its FX) end at 0 dB. */
export interface MasterRange {
  maxDb: number;
  marks: readonly number[];
}
export const SYNTH80_MASTER: MasterRange = { maxDb: 0, marks: [0, -6, -12, -18, -24] };

function masterMarks({ maxDb, marks }: MasterRange): WhiteFaderMark[] {
  return marks.map((db) => ({
    pos: (db - MASTER_MIN_DB) / (maxDb - MASTER_MIN_DB),
    label: db > 0 ? `+${db}` : String(db),
  }));
}
export const LCD_DIVIDER = 'rgba(0,0,0,0.25)';
/** Synth-80's LevelMeter colours (its theme's primary at the bottom). */
const SYNTH80_METER: MeterBarColors = {
  background: '#161616',
  low: '#4fc3f7',
  warn: '#ffeb3b',
  clip: '#ff5252',
  tick: '#666',
  border: '#333',
};

export const isOn = (c: ParamControl) => (c.param?.value ?? 0) >= 0.5;

/** A readout without the unit the view shows on its own (Synth-80 sends "-12.0 dB", FX "-12.0"). */
const withoutUnit = (text: string | undefined, unit: string) =>
  (text ?? '').replace(new RegExp(`\\s*${unit}$`, 'i'), '');

/** Several parameter changes one after another, each as its own gesture (as the plugin UI). */
function writeAll(writes: readonly ParamWrite[], byId: Map<string, ParamControl>) {
  for (const w of writes) byId.get(w.id)?.commit(w.value);
}

/** The effect chain's state and edits (the plugin's EffectsRack), with the selected slot. */
export function useFxRack() {
  const types = readFxMeta(useInstanceState());
  const slots = useSlots();
  const byId = useMemo(() => controlsById(slots), [slots]);
  const [selected, setSelected] = useState(0);

  const typeCount = (s: (typeof slots)[number]) => s.type.param?.labels?.length ?? 16;
  const chain = slots.map((s) => {
    const id = typeIdFromNorm(s.type.param?.value ?? 0, typeCount(s));
    return {
      slot: s.slot,
      typeId: id,
      name: findType(types, id)?.name ?? (id === 0 ? 'Off' : `#${id}`),
      bypassed: isOn(s.bypass),
    };
  });

  const toggleBypass = (slot: number) => {
    const s = slots[slot];
    s.bypass.commit(isOn(s.bypass) ? 0 : 1);
    setSelected(slot);
  };
  const selectType = (slot: number, type: (typeof types)[number]) => {
    writeAll(typeChangeWrites(slot, type, typeCount(slots[slot])), byId);
    setSelected(slot);
  };
  const move = (src: number, target: number) => {
    writeAll(
      reorderWrites(src, target, (id) => byId.get(id)?.param?.value ?? 0),
      byId,
    );
    setSelected((cur) => shiftSelected(cur, src, target));
  };

  return { types, slots, chain, selected, setSelected, toggleBypass, selectType, move };
}

/** The LCD's "● EFFECT CHAIN": the whole chain's bypass (FX_MASTER_BYPASS, On = bypassed). */
export function ChainBypass({ disabled }: { disabled: boolean }) {
  const bypass = useParam('FX_MASTER_BYPASS');
  const on = !isOn(bypass);
  return (
    <ButtonBase
      aria-pressed={on}
      aria-label={on ? 'Bypass the effect chain' : 'Enable the effect chain'}
      disabled={disabled || bypass.param === undefined}
      onClick={() => bypass.commit(on ? 1 : 0)}
      sx={{
        gap: 0.75,
        px: 0.75,
        height: 28,
        borderRadius: '4px',
        color: LCD_INK,
        '&:hover': { bgcolor: 'rgba(0,0,0,0.08)' },
      }}
    >
      <Box
        sx={{
          width: 9,
          height: 9,
          borderRadius: '50%',
          border: `1px solid ${LCD_INK}`,
          bgcolor: on ? LCD_INK : 'transparent',
        }}
      />
      <Typography sx={{ fontSize: '10.5px', fontWeight: 700, letterSpacing: '0.08em' }}>
        EFFECT CHAIN
      </Typography>
    </ButtonBase>
  );
}

export function PatchVolume({ disabled, size = 52 }: { disabled: boolean; size?: number }) {
  const patch = useParam('PATCH_VOLUME');
  const min = patch.param?.minReal ?? -12;
  const max = patch.param?.maxReal ?? 12;
  const v = patch.param?.value ?? 0.5;
  const db = min + (max - min) * v;
  return (
    <LcdKnob
      label={'Patch\nVolume'}
      position={v}
      defaultPosition={patch.param?.defaultNorm ?? 0.5}
      bipolar
      size={size}
      valueText={`${db >= 0 ? '+' : ''}${db.toFixed(1)} dB`}
      entryText={`${db >= 0 ? '+' : ''}${db.toFixed(1)}`}
      unit="dB"
      signed
      parseValue={(t) => {
        const n = parseEntryNumber(t);
        return n !== null ? Math.min(1, Math.max(0, (n - min) / (max - min))) : null;
      }}
      disabled={disabled || patch.param === undefined}
      onBegin={patch.begin}
      onChange={patch.set}
      onEnd={patch.end}
    />
  );
}

/** VOLUME on the metal: the white master fader and the output meter (the plugin's right edge). */
export function MasterVolume({
  disabled,
  height,
  range = SYNTH80_MASTER,
}: {
  disabled: boolean;
  height: number;
  /** The fader's dB range (Synth81Z's goes to +12 dB). */
  range?: MasterRange;
}) {
  const master = useParam('MASTER_VOLUME');
  const marks = useMemo(() => masterMarks(range), [range]);
  const fields = useLevelFieldIndex();
  const readers = useMemo(() => zeroIoReaders(fields), [fields]);
  const hasMeter = fields.outPeakL !== undefined;
  // The fader's travel starts under its "VOLUME" label and the cap's top room; the meter lines up.
  const railTop = 18 + 15;
  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, justifyContent: 'center' }}>
      <WhiteFader
        label="Volume"
        position={master.param?.value ?? 1}
        defaultPosition={master.param?.defaultNorm ?? 1}
        marks={marks}
        value={withoutUnit(master.param?.displayText, 'dB')}
        unit="dB"
        parseValue={(t) => {
          const n = parseEntryNumber(t);
          return n !== null
            ? Math.min(1, Math.max(0, (n - MASTER_MIN_DB) / (range.maxDb - MASTER_MIN_DB)))
            : null;
        }}
        height={height}
        disabled={disabled || master.param === undefined}
        onBegin={master.begin}
        onChange={master.set}
        onEnd={master.end}
      />
      {hasMeter && (
        <Box sx={{ display: 'flex', gap: '3px', pt: `${railTop}px` }}>
          <ZeroMeterBar
            read={readers.outPeakL}
            scale={METER_SCALE}
            marks={[]}
            width={8}
            height={height}
            colors={SYNTH80_METER}
          />
          <ZeroMeterBar
            read={readers.outPeakR}
            scale={METER_SCALE}
            marks={[]}
            width={8}
            height={height}
            colors={SYNTH80_METER}
          />
          <MeterScaleLabels height={height} />
        </Box>
      )}
    </Box>
  );
}

/** The dB labels right of the meter, as the plugin's DbScale. */
function MeterScaleLabels({ height }: { height: number }) {
  return (
    <Box aria-hidden="true" sx={{ position: 'relative', width: 16, height, ml: '1px' }}>
      {METER_MARKS.map((db) => (
        <Box
          key={db}
          component="span"
          sx={{
            position: 'absolute',
            left: 0,
            top: (1 - meterUnit(METER_SCALE, db)) * height,
            transform: 'translateY(-50%)',
            fontFamily: monoFontFamily,
            fontSize: '9px',
            lineHeight: 1,
            color: 'rgba(230,238,242,0.92)',
          }}
        >
          {db}
        </Box>
      ))}
    </Box>
  );
}
