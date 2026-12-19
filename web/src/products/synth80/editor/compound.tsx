// The panel's compound controls (Synth-80 webui EnvelopePanel / ADSRGraph / VcoRangeControl /
// LfoSyncFader): each shows one of several parameters depending on a switch, or several at once.
import Box from '@mui/material/Box';
import { darken, lighten } from '@mui/material/styles';
import { useContext, useId, useRef, useState } from 'react';
import type { ParamControl } from '../../../core';
import type { ToneParam } from '../params';
import {
  EDITOR_SELECTOR_ROWS,
  ON_OFF_LABELS,
  VCO_RANGE_SEMI_STEPS,
  VCO1_RANGES,
  VCO2_RANGES,
} from './labels';
import { useSectionParam, useToneParam } from './model';
import { Fader, Knob, ModeToggle, modeToggleTop, PanelStyleContext, Selector } from './panel';

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const isOnNorm = (c: ParamControl) => (c.param?.value ?? 0) >= 0.5;
const stepsOf = (c: ParamControl, fallback: number) => c.param?.labels?.length ?? fallback;

// ---- LFO RATE with SYNC -------------------------------------------------------------------------

/** LFO-1 RATE: the free rate, or with SYNC the note division (LFO1_SYNC_ON / _SYNC_DIV). */
export function Lfo1RateFader() {
  const rate = useToneParam('LFO1_RATE');
  const syncOn = useToneParam('LFO1_SYNC_ON');
  const div = useToneParam('LFO1_SYNC_DIV');
  const on = isOnNorm(syncOn);
  return (
    <Box sx={{ position: 'relative', display: 'flex', height: '100%', minHeight: 0 }}>
      {on ? (
        <Fader control={div} label="RATE" scale="left" steps={stepsOf(div, 22)} />
      ) : (
        <Fader control={rate} label="RATE" scale="left" />
      )}
      <ModeToggle
        label="SYNC"
        active={on}
        onToggle={() => syncOn.commit(on ? 0 : 1)}
        top={modeToggleTop(1)}
      />
    </Box>
  );
}

/** MOD & AFTER TOUCH's LFO-2 RATE knob, with SYNC (per-section patch parameters). */
export function Lfo2RateKnob() {
  const rate = useSectionParam('LFO2_RATE');
  const syncOn = useSectionParam('LFO2_SYNC_ON');
  const div = useSectionParam('LFO2_SYNC_DIV');
  const on = isOnNorm(syncOn);
  return (
    <Box sx={{ position: 'relative', display: 'flex', height: '100%', minHeight: 0 }}>
      {on ? (
        <Knob control={div} label={'LFO-2\nRATE'} steps={stepsOf(div, 22)} />
      ) : (
        <Knob control={rate} label={'LFO-2\nRATE'} />
      )}
      <ModeToggle
        label="SYNC"
        active={on}
        onToggle={() => syncOn.commit(on ? 0 : 1)}
        top={modeToggleTop(2)}
      />
    </Box>
  );
}

// ---- VCO RANGE with KNOB ------------------------------------------------------------------------

const SEMI_MAX = VCO_RANGE_SEMI_STEPS - 1;

/** The semitone position that matches the octave switch (Synth-80 ui-control/vcoRange.ts). */
export function semiNormForKnobOn(vco2: boolean, rangeNorm: number, semiNorm: number): number {
  const steps = vco2 ? 7 : 5;
  const idx = Math.round(clamp01(rangeNorm) * (steps - 1));
  const oct = vco2 ? idx - 1 : idx;
  if (oct < 0 || oct > 4) return semiNorm; // VCO-2 LOW / HI: no octave to start from
  const semiOct = Math.min(4, Math.floor(Math.round(clamp01(semiNorm) * SEMI_MAX) / 12));
  if (semiOct === oct) return semiNorm;
  return (oct * 12) / SEMI_MAX;
}

/** RANGE: the octave switch, or with KNOB a semitone knob (VCOn_RANGE_KNOB / _RANGE_SEMI). */
export function VcoRange({ vco2 }: { vco2: boolean }) {
  const range = useToneParam(vco2 ? 'VCO2_RANGE' : 'VCO1_RANGE');
  const knob = useToneParam(vco2 ? 'VCO2_RANGE_KNOB' : 'VCO1_RANGE_KNOB');
  const semi = useToneParam(vco2 ? 'VCO2_RANGE_SEMI' : 'VCO1_RANGE_SEMI');
  const on = isOnNorm(knob);
  const toggle = () => {
    if (on) {
      knob.commit(0);
      return;
    }
    const cur = semi.param?.value ?? 0.5;
    const next = semiNormForKnobOn(vco2, range.param?.value ?? 0, cur);
    if (next !== cur) semi.commit(next);
    knob.commit(1);
  };
  return (
    <Box
      sx={{
        position: 'relative',
        display: 'grid',
        gridTemplateRows: 'minmax(0, 1fr)',
        height: '100%',
        minHeight: 0,
      }}
    >
      <Box
        sx={{
          gridArea: '1 / 1',
          display: 'flex',
          justifyContent: 'center',
          minHeight: 0,
          visibility: on ? 'hidden' : 'visible',
        }}
      >
        <Selector
          control={range}
          label="RANGE"
          options={vco2 ? VCO2_RANGES : VCO1_RANGES}
          rows={EDITOR_SELECTOR_ROWS}
          rowFloor={vco2 ? 11 : 14}
        />
      </Box>
      <Box
        sx={{
          gridArea: '1 / 1',
          display: 'flex',
          justifyContent: 'center',
          minHeight: 0,
          visibility: on ? 'visible' : 'hidden',
        }}
      >
        <Knob control={semi} label="RANGE" size={49} steps={VCO_RANGE_SEMI_STEPS} />
      </Box>
      <ModeToggle label="KNOB" active={on} onToggle={toggle} top={modeToggleTop(1)} />
    </Box>
  );
}

// ---- Envelope -----------------------------------------------------------------------------------

const HANDLE_R = 4;
/** The handles' touch size (they are drawn small, as the plugin). */
const HANDLE_HIT = 34;
const PAD = HANDLE_R + 1;
const SUM = 7;

type EnvNames = {
  a: ToneParam;
  d: ToneParam;
  s: ToneParam;
  r: ToneParam;
};

/**
 * The plugin's ADSR graph: drag A (time), D/S (time and level) and R (time) on the curve.
 * The handles' touch areas are HTML boxes with touch-action none (iOS Safari does not honour it
 * on SVG shapes), so dragging a point never scrolls the panel.
 */
function AdsrGraph({ names }: { names: EnvNames }) {
  const { accent, locked } = useContext(PanelStyleContext);
  const a = useToneParam(names.a);
  const d = useToneParam(names.d);
  const s = useToneParam(names.s);
  const r = useToneParam(names.r);
  const fillId = useId();
  const [size, setSize] = useState({ w: 200, h: 80 });
  const boxRef = useRef<HTMLDivElement | null>(null);
  const roRef = useRef<ResizeObserver | null>(null);
  const measure = (el: HTMLDivElement | null) => {
    boxRef.current = el;
    roRef.current?.disconnect();
    roRef.current = null;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      setSize((cur) => (cur.w === w && cur.h === h ? cur : { w, h }));
    });
    ro.observe(el);
    roRef.current = ro;
  };

  const W = size.w;
  const H = size.h;
  const top = PAD;
  const bottom = H - PAD;
  const height = bottom - top;
  const left = PAD;
  const innerW = Math.max(0, W - PAD - left);
  const aZone = innerW * (2 / SUM);
  const dZone = innerW * (2 / SUM);
  const sHold = innerW * (1 / SUM);
  const rZone = innerW * (2 / SUM);
  const av = a.param?.value ?? 0;
  const dv = d.param?.value ?? 0;
  const sv = s.param?.value ?? 0;
  const rv = r.param?.value ?? 0;
  const aX = left + aZone * av;
  const dX = left + aZone + dZone * dv;
  const sEndX = dX + sHold;
  const rX = sEndX + rZone * rv;
  const sY = top + (1 - sv) * height;
  const path = `M ${left} ${bottom} L ${aX.toFixed(2)} ${top} L ${dX.toFixed(2)} ${sY.toFixed(2)} L ${sEndX.toFixed(2)} ${sY.toFixed(2)} L ${rX.toFixed(2)} ${bottom}`;
  const grid = darken('#252525', 0.4);

  /** A handle drag: x moves `xc` across `xSpan` px, y moves `yc` across the graph's height. */
  const startDrag = (
    e: React.PointerEvent<HTMLDivElement>,
    xc: ParamControl | null,
    xSpan: number,
    yc: ParamControl | null,
  ) => {
    if (locked) return;
    e.stopPropagation();
    e.preventDefault();
    const target = e.currentTarget;
    try {
      target.setPointerCapture(e.pointerId);
    } catch {
      // The drag still follows the pointer while it stays over the handle.
    }
    // Screen px per graph px (the panel may be scaled to fit a tablet).
    const box = boxRef.current;
    const k = box && W > 0 ? box.getBoundingClientRect().width / W || 1 : 1;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const xv0 = xc?.param?.value ?? 0;
    const yv0 = yc?.param?.value ?? 0;
    xc?.begin();
    yc?.begin();
    const onMove = (ev: PointerEvent) => {
      if (xc && xSpan > 0) xc.set(clamp01(xv0 + (ev.clientX - x0) / (xSpan * k)));
      if (yc && height > 0) yc.set(clamp01(yv0 - (ev.clientY - y0) / (height * k)));
    };
    const onUp = (ev: PointerEvent) => {
      try {
        target.releasePointerCapture(ev.pointerId);
      } catch {
        // already released
      }
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      target.removeEventListener('pointercancel', onUp);
      xc?.end();
      yc?.end();
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', onUp);
  };

  const hit = (
    key: string,
    label: string,
    cx: number,
    cy: number,
    onDown: (e: React.PointerEvent<HTMLDivElement>) => void,
  ) => (
    <Box
      key={key}
      role="slider"
      aria-label={label}
      onPointerDown={onDown}
      sx={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: HANDLE_HIT,
        height: HANDLE_HIT,
        marginLeft: `${-HANDLE_HIT / 2}px`,
        marginTop: `${-HANDLE_HIT / 2}px`,
        borderRadius: '50%',
        touchAction: 'none',
        cursor: 'move',
        zIndex: 1,
      }}
      // Inline and a transform: the position changes on every frame of a drag (no layout).
      style={{ transform: `translate(${cx}px, ${cy}px)` }}
    />
  );

  return (
    <Box ref={measure} sx={{ width: '100%', height: '100%', position: 'relative' }}>
      <svg
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        style={{ position: 'absolute', inset: 0, display: 'block', overflow: 'visible' }}
        aria-hidden="true"
      >
        <defs>
          <linearGradient
            id={fillId}
            gradientUnits="userSpaceOnUse"
            x1={0}
            y1={top}
            x2={0}
            y2={bottom}
          >
            <stop offset="0%" stopColor={accent} stopOpacity={0.35} />
            <stop offset="100%" stopColor={accent} stopOpacity={0.09} />
          </linearGradient>
        </defs>
        {[aZone, aZone + dZone, aZone + dZone + sHold].map((x, i) => (
          <line
            key={['a', 'd', 's'][i]}
            x1={left + x}
            y1={top}
            x2={left + x}
            y2={bottom}
            stroke={grid}
            strokeWidth={0.5}
          />
        ))}
        <path d={`${path} L ${left} ${bottom} Z`} fill={`url(#${fillId})`} />
        <path d={path} fill="none" stroke={accent} strokeWidth={1.5} strokeLinejoin="round" />
        {[
          [aX, top],
          [dX, sY],
          [rX, bottom],
        ].map(([x, y], i) => (
          <circle
            key={['a', 'ds', 'r'][i]}
            cx={x}
            cy={y}
            r={HANDLE_R}
            fill={lighten(accent, 0.4)}
            stroke={accent}
            strokeWidth={1.2}
          />
        ))}
      </svg>
      {hit('a', 'Attack', aX, top, (e) => startDrag(e, a, aZone, null))}
      {hit('ds', 'Decay and sustain', dX, sY, (e) => startDrag(e, d, dZone, s))}
      {hit('r', 'Release', rX, bottom, (e) => startDrag(e, r, rZone, null))}
    </Box>
  );
}

/** ENV-1 / ENV-2: DYNAMICS switch, the graph over A / D / S / R knobs, KEY FOLLOW. */
export function EnvelopePanel({ env, page = false }: { env: 1 | 2; page?: boolean }) {
  const n = env === 1 ? 'ENV1' : 'ENV2';
  const names: EnvNames = {
    a: `${n}_ATTACK`,
    d: `${n}_DECAY`,
    s: `${n}_SUSTAIN`,
    r: `${n}_RELEASE`,
  };
  return (
    <Box
      sx={{ width: '100%', alignSelf: 'stretch', display: 'flex', alignItems: 'stretch', gap: 0.5 }}
    >
      <Selector
        p={{ tone: `${n}_DYNAMICS_ON` }}
        label={'DYNA-\nMICS'}
        options={ON_OFF_LABELS}
        rows={page ? 5 : EDITOR_SELECTOR_ROWS}
      />
      <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <Box sx={{ flex: 1, minHeight: 0, display: 'flex' }}>
          <AdsrGraph names={names} />
        </Box>
        <Box
          sx={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-around',
            mt: 0.5,
          }}
        >
          <Knob p={{ tone: names.a }} label="A" size={26} labelHeight={16} />
          <Knob p={{ tone: names.d }} label="D" size={26} labelHeight={16} />
          <Knob p={{ tone: names.s }} label="S" size={26} labelHeight={16} />
          <Knob p={{ tone: names.r }} label="R" size={26} labelHeight={16} />
        </Box>
      </Box>
      <Fader p={{ tone: `${n}_KEY_FOLLOW` }} label={'KEY\nFOLLOW'} scale="both" width={34} />
    </Box>
  );
}

/** The SYNC switch laid over the VCO-1 / VCO-2 divider, with its own small strip. */
export function VcoSyncOverlay({ stripColor }: { stripColor: string }) {
  const sync = useToneParam('VCO_SYNC');
  return (
    <Box
      sx={{
        position: 'absolute',
        top: 'calc(50% + 12px)',
        gridColumnStart: 2,
        gridColumnEnd: 3,
        justifySelf: 'end',
        transform: 'translate(50%, -50%)',
        zIndex: 2,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
      }}
    >
      <Box
        sx={{
          bgcolor: stripColor,
          color: '#192229',
          fontSize: 9.5,
          fontWeight: 700,
          letterSpacing: '0.1em',
          px: 1,
          height: 16,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          pt: '2px',
        }}
      >
        SYNC
      </Box>
      <Box sx={{ mt: 2 }}>
        <Selector control={sync} options={['Off', '1→2', '2→1']} hideLabel solid />
      </Box>
    </Box>
  );
}

/** True when the parameter is disabled by another one (the plugin's ParamMutedIfDisabled). */
export function Muted({ off, children }: { off: boolean; children: React.ReactNode }) {
  return <Box sx={{ opacity: off ? 0.4 : 1, transition: 'opacity 150ms ease' }}>{children}</Box>;
}
