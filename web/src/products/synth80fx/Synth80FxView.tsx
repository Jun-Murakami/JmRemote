import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useState } from 'react';
import {
  ControlScreen,
  type MeterBarColors,
  meterUnit,
  type ParamControl,
  useActiveInstance,
  useInstanceState,
  useLevelFieldIndex,
  useParam,
  ZeroMeterBar,
  zeroIoReaders,
} from '../../core';
import { monoFontFamily } from '../../design';
import { EffectChain } from './EffectChain';
import { LcdKnob } from './LcdKnob';
import { LCD_INK, lcdPanelSx, metalFaceplateSx } from './lcd';
import {
  findType,
  type ParamWrite,
  readFxMeta,
  reorderWrites,
  shiftSelected,
  typeChangeWrites,
  typeIdFromNorm,
} from './meta';
import { SlotEditor } from './SlotEditor';
import { controlsById, useSlots } from './useSlots';
import { WhiteFader, type WhiteFaderMark } from './WhiteFader';

// Synth-80 FX on the phone, in the plugin's look: the brushed-metal faceplate with the LCD set into
// it. On the LCD: the effect chain's master bypass, the chain (folding onto two rows when narrow),
// the selected slot's knobs on a grid, and the patch volume. On the metal beside or under the LCD:
// the master volume with the output meter.

const WIDE = 600;
const MASTER_MIN_DB = -30;
const METER_SCALE = { minDb: -30, maxDb: 0, midDb: -15 };
const METER_MARKS = [0, -6, -12, -18, -24] as const;
const MASTER_MARKS: readonly WhiteFaderMark[] = [0, -6, -12, -18, -24].map((db) => ({
  pos: (db - MASTER_MIN_DB) / -MASTER_MIN_DB,
  label: String(db),
}));
const LCD_DIVIDER = 'rgba(0,0,0,0.25)';
/** Synth-80's LevelMeter colours (its theme's primary at the bottom). */
const SYNTH80_METER: MeterBarColors = {
  background: '#161616',
  low: '#4fc3f7',
  warn: '#ffeb3b',
  clip: '#ff5252',
  tick: '#666',
  border: '#333',
};

const isOn = (c: ParamControl) => (c.param?.value ?? 0) >= 0.5;

function useWidth(): [(el: HTMLElement | null) => void, number] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);
  // One justified effect: observes the element's width (external system).
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      setWidth(Math.floor(entries[0]?.contentRect.width ?? 0));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, width];
}

/** Several parameter changes one after another, each as its own gesture (as the plugin UI). */
function writeAll(writes: readonly ParamWrite[], byId: Map<string, ParamControl>) {
  for (const w of writes) byId.get(w.id)?.commit(w.value);
}

/** The LCD's "● EFFECT CHAIN": the whole chain's bypass (FX_MASTER_BYPASS, On = bypassed). */
function ChainBypass({ disabled }: { disabled: boolean }) {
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

function PatchVolume({ disabled }: { disabled: boolean }) {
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
      size={52}
      valueText={`${db >= 0 ? '+' : ''}${db.toFixed(1)} dB`}
      parseValue={(t) => {
        const n = Number.parseFloat(t.replace(/db/i, ''));
        return Number.isFinite(n) ? Math.min(1, Math.max(0, (n - min) / (max - min))) : null;
      }}
      disabled={disabled || patch.param === undefined}
      onBegin={patch.begin}
      onChange={patch.set}
      onEnd={patch.end}
    />
  );
}

/** VOLUME on the metal: the white master fader and the output meter (the plugin's right edge). */
function MasterVolume({ disabled, height }: { disabled: boolean; height: number }) {
  const master = useParam('MASTER_VOLUME');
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
        marks={MASTER_MARKS}
        value={master.param?.displayText ?? ''}
        unit="dB"
        parseValue={(t) => {
          const n = Number.parseFloat(t.replace(/db/i, ''));
          return Number.isFinite(n)
            ? Math.min(1, Math.max(0, (n - MASTER_MIN_DB) / -MASTER_MIN_DB))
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

export function Synth80FxView() {
  const { missing } = useActiveInstance();
  const types = readFxMeta(useInstanceState());
  const slots = useSlots();
  const byId = useMemo(() => controlsById(slots), [slots]);
  const [selected, setSelected] = useState(0);
  const [measure, width] = useWidth();
  const [lcdMeasure, lcdWidth] = useWidth();
  const wide = width >= WIDE;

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
  const sel = slots[selected];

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

  // The edit page shares the LCD with the patch volume column when wide.
  const editorWidth = wide ? Math.max(0, lcdWidth - 120) : lcdWidth;

  return (
    <ControlScreen title="Synth-80 FX">
      <Paper
        ref={measure}
        elevation={0}
        sx={{
          // Landscape: as tall as its content, at the top (no empty black below it); it still
          // scrolls when taller than the screen. Portrait: the whole height.
          flex: wide ? '0 1 auto' : 1,
          minHeight: 0,
          overflowY: 'auto',
          borderRadius: 1,
          p: 1.5,
          display: 'flex',
          flexDirection: wide ? 'row' : 'column',
          alignItems: wide ? 'flex-start' : 'stretch',
          gap: 2,
          scrollbarWidth: 'none',
          '&::-webkit-scrollbar': { display: 'none' },
          ...metalFaceplateSx,
        }}
      >
        <Box
          ref={lcdMeasure}
          sx={{
            flex: 1,
            minWidth: 0,
            p: 1,
            display: 'flex',
            flexDirection: 'column',
            gap: 1.25,
            ...lcdPanelSx,
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center' }}>
            <ChainBypass disabled={missing} />
          </Box>
          {types.length === 0 && (
            <Typography sx={{ fontSize: '0.8rem', color: LCD_INK }}>
              Waiting for the effect list from the plugin…
            </Typography>
          )}
          <EffectChain
            slots={chain}
            types={types}
            selected={selected}
            disabled={missing}
            onSelect={setSelected}
            onToggleBypass={toggleBypass}
            onSelectType={selectType}
            onMove={move}
          />
          <Box sx={{ height: '1px', bgcolor: LCD_DIVIDER, mx: -1 }} />
          <Box sx={{ display: 'flex', flexDirection: wide ? 'row' : 'column', gap: 1.5 }}>
            <Box sx={{ flex: 1, minWidth: 0, py: 0.5 }}>
              {sel && (
                <SlotEditor
                  slot={selected}
                  type={findType(types, chain[selected].typeId)}
                  bypassed={isOn(sel.bypass)}
                  params={sel.params}
                  width={editorWidth}
                  disabled={missing}
                />
              )}
            </Box>
            <Box
              sx={{
                flexShrink: 0,
                display: 'flex',
                justifyContent: 'center',
                ...(wide
                  ? { width: 110, borderLeft: `1px dashed ${LCD_DIVIDER}`, pl: 1 }
                  : { borderTop: `1px dashed ${LCD_DIVIDER}`, pt: 1.25 }),
              }}
            >
              <PatchVolume disabled={missing} />
            </Box>
          </Box>
        </Box>
        <Box sx={{ flexShrink: 0, pt: wide ? 0 : 0.5 }}>
          <MasterVolume disabled={missing} height={wide ? 170 : 150} />
        </Box>
      </Paper>
    </ControlScreen>
  );
}
