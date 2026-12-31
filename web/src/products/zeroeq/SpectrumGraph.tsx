import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { memo, useEffect, useLayoutEffect, useRef } from 'react';
import {
  type ParamAccess,
  subscribeMeterFrames,
  subscribeParamChanges,
  useParamAccess,
  useSpectrumReader,
} from '../../core';
import { spectrumByteToDb } from '../../protocol/types';
import {
  BANDS,
  bandParamId,
  choiceIndex,
  choiceNorm,
  EQ_DB_RANGES,
  FREQ,
  GAIN,
  Q,
  SLOPE_VALUES_DB,
} from './bands';
import { sampleSingleBandDb } from './eqCurve';
import { PINCH_DEAD_PX, PINCH_PICK_RADIUS_PX, pinchedQ, pinchedSlopeIndex } from './pinch';
import { type BandValues, bandValues } from './useBands';

// ZeroEQ's spectrum editor (SpectrumEditor.tsx) on the phone: the Pre / Post spectrum (FrameType
// 2, 256 log bins each), every band's fill, the summed curve and the band nodes. A finger on a
// node drags its frequency (x) and gain (y; the resonance of an HP / LP), a double-tap switches
// the band on / off. The ±dB span, Reset All and the Spectrum switch sit on top, as in the plugin.
//
// Drawn as three stacked canvases, each redrawn only for what changes it (docs/05):
//  - grid: background, dB / frequency lines and labels. Size and ±dB span only.
//  - spectrum: Pre / Post. Each new spectrum frame (30 Hz), nothing else.
//  - eq: band fills, the summed curve and the nodes. A band's parameter, the span or the selected
//    band; read from the store with ParamAccess.get and drawn on the next animation frame, so a
//    drag never re-renders React and several changes in one frame draw once. Only the bands that
//    changed have their response computed again.
// The canvases are at most 2x the CSS pixels (3x phones draw 56 % fewer pixels; the lines and
// fills look the same), and the box is `contain: strict`: its repaints never reach the page.

const SPEC_DB_MIN = -90;
const HZ_MIN = 20;
const HZ_MAX = 22000;
const FREQ_GRID = [20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
const FREQ_LABELS: Record<number, string> = {
  20: '20',
  50: '50',
  100: '100',
  200: '200',
  500: '500',
  1000: '1k',
  2000: '2k',
  5000: '5k',
  10000: '10k',
  20000: '20k',
};
/** Curve points: one per CSS pixel of width, within these bounds. */
const CURVE_SAMPLES_MIN = 160;
const CURVE_SAMPLES_MAX = 384;
const SAMPLE_RATE = 48000;
const SPECTRUM_BINS = 256;
/** Touch target around a node (the plugin uses 14 px for a mouse). */
const HIT_RADIUS_PX = 24;
const DOUBLE_TAP_MS = 320;
const NODE_RADIUS = 7;
const MAX_DPR = 2;
const BACKGROUND = '#15181b';

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const hzToX = (hz: number, w: number) => (Math.log(hz / HZ_MIN) / Math.log(HZ_MAX / HZ_MIN)) * w;
const xToHz = (x: number, w: number) => HZ_MIN * (HZ_MAX / HZ_MIN) ** clamp(x / w, 0, 1);
const eqDbToY = (db: number, h: number, max: number) =>
  h / 2 - (clamp(db, -max, max) / max) * (h / 2);
const yToEqDb = (y: number, h: number, max: number) =>
  clamp(((h / 2 - y) / (h / 2)) * max, -max, max);
const specDbToY = (db: number, h: number) => (clamp(db, SPEC_DB_MIN, 0) / SPEC_DB_MIN) * h;

function darkerHex(hex: string, amount: number): string {
  const f = Math.max(0, 1 - amount);
  const ch = (i: number) =>
    Math.round(Number.parseInt(hex.slice(i, i + 2), 16) * f)
      .toString(16)
      .padStart(2, '0');
  return `#${ch(1)}${ch(3)}${ch(5)}`;
}

/** Each band's fill, outline and halo colours, made once. */
const BAND_FILL = BANDS.map((d) => `${d.color}38`);
const BAND_STROKE = BANDS.map((d) => `${darkerHex(d.color, 0.25)}CC`);
const BAND_HALO = BANDS.map((d) => `${d.color}44`);

/** Sizes a canvas to the box at up to MAX_DPR and returns its context, scaled to CSS pixels. */
function prepare(
  canvas: HTMLCanvasElement | null,
  width: number,
  height: number,
  opaque = false,
): CanvasRenderingContext2D | null {
  if (!canvas || width <= 0 || height <= 0) return null;
  const dpr = Math.min(MAX_DPR, Math.max(1, window.devicePixelRatio || 1));
  const pw = Math.round(width * dpr);
  const ph = Math.round(height * dpr);
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
  const ctx = canvas.getContext('2d', { alpha: !opaque });
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

function drawGrid(ctx: CanvasRenderingContext2D, width: number, height: number, eqDbMax: number) {
  ctx.fillStyle = BACKGROUND;
  ctx.fillRect(0, 0, width, height);
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 1;
  const step = eqDbMax / 4;
  ctx.beginPath();
  for (const n of [-3, -2, -1, 1, 2, 3]) {
    const y = Math.round(eqDbToY(n * step, height, eqDbMax)) + 0.5;
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  for (const hz of FREQ_GRID) {
    const x = Math.round(hzToX(hz, width)) + 0.5;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  const zeroY = Math.round(eqDbToY(0, height, eqDbMax)) + 0.5;
  ctx.beginPath();
  ctx.moveTo(0, zeroY);
  ctx.lineTo(width, zeroY);
  ctx.stroke();

  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.font = '10px "Red Hat Mono", monospace';
  ctx.textBaseline = 'bottom';
  for (const hz of FREQ_GRID) {
    const x = Math.round(hzToX(hz, width)) + 0.5;
    ctx.textAlign = hz === 20 ? 'left' : hz === 20000 ? 'right' : 'center';
    ctx.fillText(FREQ_LABELS[hz], clamp(x, 3, width - 3), height - 3);
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (const db of [step * 2, -step * 2]) {
    const s = Number.isInteger(db) ? `${db}` : db.toFixed(1);
    ctx.fillText(db > 0 ? `+${s}` : s, 4, eqDbToY(db, height, eqDbMax));
  }
}

/** What the spectrum layer keeps between frames (made again when the size changes). */
interface SpectrumGeometry {
  width: number;
  height: number;
  /** x of each bin. */
  xs: Float32Array;
  /** y of each byte value (0..255). */
  ys: Float32Array;
  fill: CanvasGradient | null;
}

function spectrumGeometry(width: number, height: number): SpectrumGeometry {
  const xs = new Float32Array(SPECTRUM_BINS);
  for (let i = 0; i < SPECTRUM_BINS; i++) xs[i] = (i / (SPECTRUM_BINS - 1)) * width;
  const ys = new Float32Array(256);
  for (let b = 0; b < 256; b++) ys[b] = specDbToY(spectrumByteToDb(b), height);
  return { width, height, xs, ys, fill: null };
}

function drawSpectrum(
  ctx: CanvasRenderingContext2D,
  g: SpectrumGeometry,
  spectrum: Uint8Array | null,
  showPre: boolean,
  showPost: boolean,
) {
  const { width, height, xs, ys } = g;
  ctx.clearRect(0, 0, width, height);
  if (!spectrum || spectrum.length < SPECTRUM_BINS * 2 || (!showPre && !showPost)) return;
  if (!g.fill) {
    g.fill = ctx.createLinearGradient(0, 0, 0, height);
    g.fill.addColorStop(0, 'rgba(79,195,247,0.28)');
    g.fill.addColorStop(1, 'rgba(79,195,247,0.02)');
  }
  const fill = g.fill;
  ctx.lineWidth = 1.1;
  const one = (offset: number, ghost: boolean) => {
    ctx.beginPath();
    ctx.moveTo(0, height);
    for (let i = 0; i < SPECTRUM_BINS; i++) ctx.lineTo(xs[i], ys[spectrum[offset + i]]);
    ctx.lineTo(width, height);
    ctx.closePath();
    ctx.fillStyle = ghost ? 'rgba(255,255,255,0.05)' : fill;
    ctx.fill();
    ctx.strokeStyle = ghost ? 'rgba(255,255,255,0.18)' : 'rgba(79,195,247,0.45)';
    ctx.stroke();
  };
  if (showPre) one(0, showPost);
  if (showPost) one(SPECTRUM_BINS, false);
}

/** The eq layer's cache: the frequency axis for the width, and each band's response. */
interface CurveCache {
  width: number;
  freqs: number[];
  xs: Float32Array;
  /** Per band: the values its response was computed for, and the response (dB per point). */
  keys: string[];
  single: Float32Array[];
  full: Float32Array;
}

function curveCache(width: number): CurveCache {
  const n = clamp(Math.round(width), CURVE_SAMPLES_MIN, CURVE_SAMPLES_MAX);
  const freqs: number[] = [];
  const xs = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const hz = HZ_MIN * (HZ_MAX / HZ_MIN) ** (i / (n - 1));
    freqs.push(hz);
    xs[i] = hzToX(hz, width);
  }
  return {
    width,
    freqs,
    xs,
    keys: BANDS.map(() => ''),
    single: BANDS.map(() => new Float32Array(n)),
    full: new Float32Array(n),
  };
}

/** Computes again only the bands whose values changed, then the sum of the bands that are on. */
export function updateCurves(cache: CurveCache, bands: readonly BandValues[]): void {
  let changed = false;
  for (let i = 0; i < bands.length; i++) {
    const b = bands[i];
    const key = `${b.on ? 1 : 0}:${b.freqHz}:${b.gainDb}:${b.q}:${b.slopeDb}`;
    if (key === cache.keys[i]) continue;
    cache.keys[i] = key;
    changed = true;
    if (b.on) {
      cache.single[i] = sampleSingleBandDb(
        {
          on: true,
          type: b.def.type,
          freqHz: b.freqHz,
          gainDb: b.gainDb,
          q: b.q,
          slopeDbPerOct: b.slopeDb,
        },
        cache.freqs,
        SAMPLE_RATE,
      );
    }
  }
  if (!changed) return;
  const full = cache.full;
  full.fill(0);
  for (let i = 0; i < bands.length; i++) {
    if (!bands[i].on) continue;
    const s = cache.single[i];
    for (let j = 0; j < full.length; j++) full[j] += s[j];
  }
}

export { curveCache };

function drawEq(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  eqDbMax: number,
  bands: readonly BandValues[],
  cache: CurveCache,
  selected: number | null,
) {
  ctx.clearRect(0, 0, width, height);
  const { xs, full } = cache;
  const n = xs.length;
  const zeroY = Math.round(eqDbToY(0, height, eqDbMax)) + 0.5;
  // Each band's own response, filled from the 0 dB line in its colour.
  ctx.lineWidth = 1;
  for (let i = 0; i < bands.length; i++) {
    if (!bands[i].on) continue;
    const single = cache.single[i];
    ctx.beginPath();
    ctx.moveTo(xs[0], zeroY);
    for (let j = 0; j < n; j++) ctx.lineTo(xs[j], eqDbToY(single[j], height, eqDbMax));
    ctx.lineTo(xs[n - 1], zeroY);
    ctx.closePath();
    ctx.fillStyle = BAND_FILL[i];
    ctx.fill();
    ctx.strokeStyle = BAND_STROKE[i];
    ctx.stroke();
  }
  // The summed curve.
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let j = 0; j < n; j++) {
    const y = eqDbToY(full[j], height, eqDbMax);
    if (j === 0) ctx.moveTo(xs[j], y);
    else ctx.lineTo(xs[j], y);
  }
  ctx.stroke();
  // Nodes: faded when the band is off; the selected one larger with a halo.
  for (const b of bands) {
    const x = hzToX(b.freqHz, width);
    const y = eqDbToY(b.gainDb, height, eqDbMax);
    const i = b.def.index;
    const isSelected = i === selected;
    const r = isSelected ? NODE_RADIUS + 2 : NODE_RADIUS;
    ctx.globalAlpha = b.on ? 1 : 0.4;
    if (isSelected) {
      ctx.beginPath();
      ctx.arc(x, y, r + 5, 0, Math.PI * 2);
      ctx.fillStyle = BAND_HALO[i];
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = b.def.color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.lineWidth = isSelected ? 1.6 : 1;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

/** Every band as the store holds it now (no subscription: read when drawing or touching). */
function readBands(access: ParamAccess): BandValues[] {
  return BANDS.map((def) => bandValues(def, (id) => access.get(id)?.value));
}

interface SpectrumGraphProps {
  width: number;
  height: number;
  /** EQ_DB_RANGE index. */
  rangeIndex: number;
  onRangeIndex: (index: number) => void;
  showPre: boolean;
  showPost: boolean;
  spectrumOn: boolean;
  onToggleSpectrum: () => void;
  onResetAll: () => void;
  /** The band whose node was touched (the strip below scrolls to it). */
  selected: number | null;
  onSelect: (index: number) => void;
  /** Whether the knob rows below are shown; the ∧ / ∨ button above 20k opens and closes them. */
  bandsOpen: boolean;
  onToggleBands: () => void;
  disabled?: boolean;
}

export const SpectrumGraph = memo(function SpectrumGraph({
  width,
  height,
  rangeIndex,
  onRangeIndex,
  showPre,
  showPost,
  spectrumOn,
  onToggleSpectrum,
  onResetAll,
  selected,
  onSelect,
  bandsOpen,
  onToggleBands,
  disabled = false,
}: SpectrumGraphProps) {
  const gridRef = useRef<HTMLCanvasElement | null>(null);
  const spectrumRef = useRef<HTMLCanvasElement | null>(null);
  const eqRef = useRef<HTMLCanvasElement | null>(null);
  const access = useParamAccess();
  const readSpectrum = useSpectrumReader();
  const eqDbMax = EQ_DB_RANGES[rangeIndex] ?? 12;

  // The props the frame callbacks read (they are set up once per size).
  const live = useRef({ eqDbMax, selected, showPre, showPost });
  live.current = { eqDbMax, selected, showPre, showPost };

  // Grid: only when the size or the ±dB span changes.
  useLayoutEffect(() => {
    const ctx = prepare(gridRef.current, width, height, true);
    if (ctx) drawGrid(ctx, width, height, eqDbMax);
  }, [width, height, eqDbMax]);

  // Spectrum: one justified effect, the shared meter frame loop (external system). A frame is
  // drawn when a new spectrum arrived or what is shown changed.
  const spectrumDirty = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a change of what is shown redraws.
  useLayoutEffect(() => {
    spectrumDirty.current = true;
  }, [showPre, showPost, spectrumOn]);
  useEffect(() => {
    const geometry = spectrumGeometry(width, height);
    let last: Uint8Array | null = null;
    spectrumDirty.current = true;
    return subscribeMeterFrames(() => {
      const spectrum = readSpectrum();
      if (!spectrumDirty.current && spectrum === last) return;
      spectrumDirty.current = false;
      last = spectrum;
      const ctx = prepare(spectrumRef.current, width, height);
      if (ctx) drawSpectrum(ctx, geometry, spectrum, live.current.showPre, live.current.showPost);
    });
  }, [width, height, readSpectrum]);

  // EQ curves and nodes: drawn on the next animation frame after a band's parameter changes
  // (store subscription, external system) or at once when the span, selection or size changes.
  const eqFrame = useRef(0);
  const cacheRef = useRef<CurveCache | null>(null);
  const drawEqNow = useRef(() => {});
  drawEqNow.current = () => {
    eqFrame.current = 0;
    const ctx = prepare(eqRef.current, width, height);
    if (!ctx) return;
    if (cacheRef.current?.width !== width) cacheRef.current = curveCache(width);
    const bands = readBands(access);
    updateCurves(cacheRef.current, bands);
    drawEq(
      ctx,
      width,
      height,
      live.current.eqDbMax,
      bands,
      cacheRef.current,
      live.current.selected,
    );
  };
  const scheduleEq = useRef(() => {
    if (!eqFrame.current) eqFrame.current = requestAnimationFrame(() => drawEqNow.current());
  }).current;
  useEffect(() => {
    const stop = subscribeParamChanges(scheduleEq);
    return () => {
      stop();
      cancelAnimationFrame(eqFrame.current);
      eqFrame.current = 0;
    };
  }, [scheduleEq]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: these change what the eq layer draws.
  useLayoutEffect(() => {
    // Before the browser paints the new size or span (no frame with a stretched layer).
    cancelAnimationFrame(eqFrame.current);
    drawEqNow.current();
  }, [width, height, eqDbMax, selected]);

  // ---- touch: drag a node (freq + gain), double-tap toggles the band, and a second finger
  //      pinches the node's Q (an HP / LP: its slope) ----
  // dx / dy: the node's offset from the finger (0 for a fresh touch: the node follows the finger;
  // the finger left after a pinch keeps the node where it is instead of pulling it over).
  const dragRef = useRef<{
    pointerId: number;
    band: number;
    begun: boolean;
    dx: number;
    dy: number;
  } | null>(null);
  const pinchRef = useRef<{
    band: number;
    ids: [number, number];
    startDistance: number;
    startQ: number;
    startSlope: number;
    slope: boolean;
    begun: boolean;
  } | null>(null);
  /** The fingers on the graph (captured), where they are now. */
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const lastTapRef = useRef<{ band: number; time: number } | null>(null);

  const nodeAt = (
    x: number,
    y: number,
    w: number,
    h: number,
    radius = HIT_RADIUS_PX,
  ): number | null => {
    let best: { i: number; d: number } | null = null;
    for (const b of readBands(access)) {
      const nx = hzToX(b.freqHz, w);
      const ny = eqDbToY(b.gainDb, h, eqDbMax);
      const d = Math.hypot(nx - x, ny - y);
      if (d <= radius && (!best || d < best.d)) best = { i: b.def.index, d };
    }
    return best?.i ?? null;
  };

  const capture = (e: React.PointerEvent<HTMLCanvasElement>) => {
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // The gesture still follows the pointer while it stays over the graph.
    }
  };

  /** A second finger landed: the node stops moving and the two fingers set its Q (or slope). */
  const startPinch = (band: number, ids: [number, number], startDistance: number) => {
    const held = dragRef.current;
    if (held?.begun) {
      access.end(bandParamId.freq(held.band));
      access.end(bandParamId.gain(held.band));
    }
    dragRef.current = null;
    lastTapRef.current = null;
    onSelect(band);
    const def = BANDS.find((d) => d.index === band) ?? BANDS[0];
    const slopes = SLOPE_VALUES_DB.length;
    pinchRef.current = {
      band,
      ids,
      startDistance,
      startQ: Q.fromNorm(access.get(bandParamId.q(band))?.value ?? Q.toNorm(def.defaultQ)),
      startSlope: choiceIndex(
        access.get(bandParamId.slope(band))?.value ?? choiceNorm(def.defaultSlopeIdx, slopes),
        slopes,
      ),
      slope: def.isSlopeType,
      begun: false,
    };
  };

  /** A finger lifted (or was lost): ends the pinch or the drag it belonged to. */
  const release = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pointers = pointersRef.current;
    if (!pointers.delete(e.pointerId)) return;
    const pinch = pinchRef.current;
    if (pinch?.ids.includes(e.pointerId)) {
      pinchRef.current = null;
      if (pinch.begun) {
        access.end(pinch.slope ? bandParamId.slope(pinch.band) : bandParamId.q(pinch.band));
      }
      // The finger still down goes back to moving the node, from where the node is now.
      const otherId = pinch.ids[0] === e.pointerId ? pinch.ids[1] : pinch.ids[0];
      const other = pointers.get(otherId);
      const b = readBands(access).find((v) => v.def.index === pinch.band);
      if (other && b) {
        const p = point(e);
        dragRef.current = {
          pointerId: otherId,
          band: pinch.band,
          begun: false,
          dx: hzToX(b.freqHz, p.w) - other.x,
          dy: eqDbToY(b.gainDb, p.h, eqDbMax) - other.y,
        };
      }
      return;
    }
    endDrag(e);
  };

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height };
  };

  const endDrag = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    if (d.begun) {
      access.end(bandParamId.freq(d.band));
      access.end(bandParamId.gain(d.band));
    }
  };

  const layer = { position: 'absolute', inset: 0, display: 'block', width, height } as const;
  return (
    <Box
      sx={{
        position: 'relative',
        width,
        height,
        borderRadius: 1,
        overflow: 'hidden',
        bgcolor: BACKGROUND,
        // Its repaints (every spectrum frame) stay inside this box.
        contain: 'strict',
      }}
    >
      {/* The grid and the spectrum under the touch layer (canvases are not read out). */}
      <canvas ref={gridRef} style={layer} />
      <canvas ref={spectrumRef} style={layer} />
      <canvas
        ref={eqRef}
        aria-label="EQ curve and spectrum"
        style={{ ...layer, touchAction: 'none' }}
        onPointerDown={(e) => {
          if (disabled || pinchRef.current) return;
          const p = point(e);
          const pointers = pointersRef.current;
          const first = [...pointers][0];
          if (first && first[0] !== e.pointerId) {
            // A second finger: pinch the node the first one holds, or the node between the two.
            const [firstId, at] = first;
            const held = dragRef.current;
            const band =
              held && held.pointerId === firstId
                ? held.band
                : nodeAt((at.x + p.x) / 2, (at.y + p.y) / 2, p.w, p.h, PINCH_PICK_RADIUS_PX);
            if (band === null) return;
            capture(e);
            pointers.set(e.pointerId, { x: p.x, y: p.y });
            startPinch(band, [firstId, e.pointerId], Math.hypot(at.x - p.x, at.y - p.y));
            return;
          }
          if (dragRef.current) return;
          // Kept even off a node: it may be the first finger of a pinch around one.
          capture(e);
          pointers.set(e.pointerId, { x: p.x, y: p.y });
          const band = nodeAt(p.x, p.y, p.w, p.h);
          if (band === null) return;
          onSelect(band);
          const now = performance.now();
          const last = lastTapRef.current;
          if (last && last.band === band && now - last.time < DOUBLE_TAP_MS) {
            lastTapRef.current = null;
            const on = access.get(bandParamId.on(band))?.value ?? 0;
            access.commit(bandParamId.on(band), on >= 0.5 ? 0 : 1);
            return;
          }
          lastTapRef.current = { band, time: now };
          dragRef.current = { pointerId: e.pointerId, band, begun: false, dx: 0, dy: 0 };
        }}
        onPointerMove={(e) => {
          const pointers = pointersRef.current;
          if (!pointers.has(e.pointerId)) return;
          const p = point(e);
          pointers.set(e.pointerId, { x: p.x, y: p.y });
          const pinch = pinchRef.current;
          if (pinch) {
            const a = pointers.get(pinch.ids[0]);
            const b = pointers.get(pinch.ids[1]);
            if (!a || !b || !pinch.ids.includes(e.pointerId)) return;
            const distance = Math.hypot(a.x - b.x, a.y - b.y);
            const id = pinch.slope ? bandParamId.slope(pinch.band) : bandParamId.q(pinch.band);
            if (!pinch.begun) {
              if (Math.abs(distance - pinch.startDistance) < PINCH_DEAD_PX) return;
              pinch.begun = true;
              access.begin(id);
            }
            access.set(
              id,
              pinch.slope
                ? choiceNorm(
                    pinchedSlopeIndex(pinch.startSlope, pinch.startDistance, distance),
                    SLOPE_VALUES_DB.length,
                  )
                : Q.toNorm(pinchedQ(pinch.startQ, pinch.startDistance, distance)),
            );
            return;
          }
          const d = dragRef.current;
          if (!d || d.pointerId !== e.pointerId) return;
          const freqId = bandParamId.freq(d.band);
          const gainId = bandParamId.gain(d.band);
          if (!d.begun) {
            d.begun = true;
            lastTapRef.current = null;
            access.begin(freqId);
            access.begin(gainId);
          }
          access.set(freqId, FREQ.toNorm(clamp(xToHz(p.x + d.dx, p.w), 20, 20000)));
          access.set(gainId, GAIN.toNorm(yToEqDb(p.y + d.dy, p.h, eqDbMax)));
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
      />
      {/* ±dB span (left) */}
      <Box sx={{ position: 'absolute', left: 6, top: 5, display: 'flex', gap: '2px' }}>
        {EQ_DB_RANGES.map((v, i) => (
          <OverlayButton key={v} active={i === rangeIndex} onClick={() => onRangeIndex(i)}>
            ±{v}
          </OverlayButton>
        ))}
      </Box>
      {/* Reset All + Spectrum (right) */}
      <Box sx={{ position: 'absolute', right: 6, top: 5, display: 'flex', gap: '4px' }}>
        <OverlayButton toggle={false} onClick={onResetAll} disabled={disabled}>
          Reset All
        </OverlayButton>
        <OverlayButton active={spectrumOn} onClick={onToggleSpectrum} disabled={disabled}>
          Spectrum
        </OverlayButton>
      </Box>
      {/* Open / close the knob rows (bottom right, just above the 20k label). */}
      <Box sx={{ position: 'absolute', right: 6, bottom: 16 }}>
        <OverlayButton
          toggle={false}
          onClick={onToggleBands}
          ariaLabel={bandsOpen ? 'Hide the band knobs' : 'Show the band knobs'}
          expanded={bandsOpen}
        >
          <svg
            width="12"
            height="8"
            viewBox="0 0 12 8"
            aria-hidden="true"
            style={{ display: 'block' }}
          >
            <polyline
              points={bandsOpen ? '1.5,1.5 6,6.5 10.5,1.5' : '1.5,6.5 6,1.5 10.5,6.5'}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </OverlayButton>
      </Box>
    </Box>
  );
});

function OverlayButton({
  active = false,
  toggle = true,
  disabled = false,
  ariaLabel,
  expanded,
  onClick,
  children,
}: {
  active?: boolean;
  /** A toggle reports its state to assistive tech; a plain action (Reset All) does not. */
  toggle?: boolean;
  disabled?: boolean;
  /** For a button whose content is an icon. */
  ariaLabel?: string;
  /** For a button that shows and hides something (aria-expanded). */
  expanded?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <ButtonBase
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-expanded={expanded}
      aria-pressed={toggle ? active : undefined}
      sx={{
        px: '6px',
        height: 22,
        fontSize: '11px',
        lineHeight: 1,
        borderRadius: '4px',
        border: '1px solid',
        borderColor: active ? 'rgba(79,195,247,0.55)' : 'rgba(255,255,255,0.12)',
        bgcolor: active ? 'rgba(79,195,247,0.22)' : 'rgba(21,24,27,0.6)',
        color: active ? '#fff' : 'rgba(255,255,255,0.55)',
        touchAction: 'manipulation',
        opacity: disabled ? 0.4 : 1,
      }}
    >
      {children}
    </ButtonBase>
  );
}
