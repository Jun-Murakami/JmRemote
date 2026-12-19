import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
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

const PORTRAIT = '(orientation: portrait)';
function subscribePortrait(onChange: () => void): () => void {
  const mq = window.matchMedia(PORTRAIT);
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}
const isPortrait = () => window.matchMedia(PORTRAIT).matches;

function useSize(): [(el: HTMLElement | null) => void, { w: number; h: number }] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  // One justified effect: observes the element's size (external system).
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver(() => {
      // The border box (the clip path is drawn in it), not the content rect.
      const r = el.getBoundingClientRect();
      const w = Math.round(r.width);
      const h = Math.round(r.height);
      setSize((cur) => (cur.w === w && cur.h === h ? cur : { w, h }));
    });
    ro.observe(el, { box: 'border-box' });
    return () => ro.disconnect();
  }, [el]);
  return [setEl, size];
}

// Portrait: the LCD keeps PATCH VOLUME in its bottom-left corner and is cut away at the bottom
// right, where the VOLUME fader and the meter sit on the metal (the plugin keeps them off the LCD).
const NOTCH_W = 128;
const NOTCH_FADER_H = 120;
/** Fader label, cap room, value box (WhiteFader) and the gap to the LCD above. */
const NOTCH_H = NOTCH_FADER_H + 68 + 12;
const LCD_RADIUS = 4;

/** The LCD's outline with the bottom-right notch, for clip-path (rounded like the panel). */
export function notchedPanelPath(
  w: number,
  h: number,
  notchW: number,
  notchH: number,
  r = LCD_RADIUS,
) {
  const nx = w - notchW;
  const ny = h - notchH;
  return [
    `M ${r} 0 H ${w - r} A ${r} ${r} 0 0 1 ${w} ${r}`,
    `V ${ny - r} A ${r} ${r} 0 0 1 ${w - r} ${ny}`,
    `H ${nx + r} A ${r} ${r} 0 0 0 ${nx} ${ny + r}`,
    `V ${h - r} A ${r} ${r} 0 0 1 ${nx - r} ${h}`,
    `H ${r} A ${r} ${r} 0 0 1 0 ${h - r} V ${r} A ${r} ${r} 0 0 1 ${r} 0 Z`,
  ].join(' ');
}

/** The panel's dark rim along the notch (the CSS border only follows the rectangle). */
function NotchRim({ w, h }: { w: number; h: number }) {
  const r = LCD_RADIUS;
  const nx = w - NOTCH_W;
  const ny = h - NOTCH_H;
  const d = [
    `M ${w - 0.5} ${ny - r - 2} V ${ny - r} A ${r - 0.5} ${r - 0.5} 0 0 1 ${w - r} ${ny - 0.5}`,
    `H ${nx + r} A ${r + 0.5} ${r + 0.5} 0 0 0 ${nx - 0.5} ${ny + r}`,
    `V ${h - r} A ${r - 0.5} ${r - 0.5} 0 0 1 ${nx - r} ${h - 0.5} H ${nx - r - 2}`,
  ].join(' ');
  return (
    <Box
      component="svg"
      aria-hidden="true"
      width={w}
      height={h}
      // The LCD gives its SVG a drop shadow; the rim is part of the panel, not a glyph on it.
      style={{ filter: 'none' }}
      sx={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}
    >
      <path d={d} fill="none" stroke="rgba(0,0,0,0.5)" strokeWidth={1} />
      <path
        d={`M ${w - r} ${ny - 1.5} H ${nx + r}`}
        stroke="rgba(255,255,255,0.08)"
        strokeWidth={1}
      />
    </Box>
  );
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

function PatchVolume({ disabled, size = 52 }: { disabled: boolean; size?: number }) {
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
  const [lcdMeasure, lcdSize] = useSize();
  // Inside the LCD's padding and border (the grid of knobs is laid out in it).
  const lcdWidth = Math.max(0, lcdSize.w - 18);
  const wide = width >= WIDE;
  // The screen's orientation, not the panel's (the panel is only as tall as its content).
  const portrait = useSyncExternalStore(subscribePortrait, isPortrait, () => false);
  const notched = !wide && lcdSize.w > NOTCH_W * 2 && lcdSize.h > NOTCH_H + 40;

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
          // As tall as its content, at the top: the metal shows the same margin above and below
          // the LCD (no empty black below it). It still scrolls when taller than the screen.
          flex: '0 1 auto',
          minHeight: 0,
          overflowY: 'auto',
          borderRadius: 1,
          p: 1.5,
          display: 'flex',
          flexDirection: wide ? 'row' : 'column',
          // Landscape: the LCD is as tall as the VOLUME column beside it (as in the plugin window).
          alignItems: 'stretch',
          gap: 2,
          scrollbarWidth: 'none',
          '&::-webkit-scrollbar': { display: 'none' },
          ...metalFaceplateSx,
        }}
      >
        <Box
          sx={{
            position: 'relative',
            flex: wide ? 1 : '0 0 auto',
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <Box
            ref={lcdMeasure}
            sx={{
              position: 'relative',
              flex: wide ? 1 : '0 0 auto',
              minWidth: 0,
              p: 1,
              pb: wide ? 1 : 0,
              display: 'flex',
              flexDirection: 'column',
              gap: 1.25,
              ...lcdPanelSx,
              ...(notched && {
                clipPath: `path('${notchedPanelPath(lcdSize.w, lcdSize.h, NOTCH_W, NOTCH_H)}')`,
              }),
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
              maxPerRow={portrait ? 3 : undefined}
            />
            <Box sx={{ height: '1px', bgcolor: LCD_DIVIDER, mx: -1 }} />
            <Box
              sx={{ display: 'flex', flexDirection: wide ? 'row' : 'column', gap: wide ? 1.5 : 0 }}
            >
              <Box sx={{ flex: 1, minWidth: 0, py: 0.5, pb: wide ? 0.5 : 1.25 }}>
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
              {wide ? (
                <Box
                  sx={{
                    flexShrink: 0,
                    display: 'flex',
                    justifyContent: 'center',
                    width: 110,
                    borderLeft: `1px dashed ${LCD_DIVIDER}`,
                    pl: 1,
                  }}
                >
                  <PatchVolume disabled={missing} />
                </Box>
              ) : (
                // Portrait: PATCH VOLUME in the LCD's bottom-left corner; the rest of that row is
                // the notch with the VOLUME fader and the meter on the metal.
                <Box sx={{ display: 'flex', height: NOTCH_H }}>
                  <Box
                    sx={{
                      flex: 1,
                      minWidth: 0,
                      ml: -1,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      borderTop: `1px dashed ${LCD_DIVIDER}`,
                    }}
                  >
                    <PatchVolume disabled={missing} size={60} />
                  </Box>
                  <Box sx={{ width: NOTCH_W - 8, flexShrink: 0 }} />
                </Box>
              )}
            </Box>
            {notched && <NotchRim w={lcdSize.w} h={lcdSize.h} />}
          </Box>
          {!wide && (
            <Box
              sx={{
                position: 'absolute',
                right: 0,
                bottom: 0,
                width: NOTCH_W,
                height: NOTCH_H,
                pt: '12px',
                pl: '12px',
                boxSizing: 'border-box',
                display: 'flex',
                justifyContent: 'center',
              }}
            >
              <MasterVolume disabled={missing} height={NOTCH_FADER_H} />
            </Box>
          )}
        </Box>
        {wide && (
          <Box sx={{ flexShrink: 0 }}>
            <MasterVolume disabled={missing} height={170} />
          </Box>
        )}
      </Paper>
    </ControlScreen>
  );
}
