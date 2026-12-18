import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { useEffect, useMemo, useRef } from 'react';
import { latestSpectrum, subscribeMeterFrames } from '../../core';
import { spectrumByteToDb } from '../../protocol/types';
import { EQ_DB_RANGES, FREQ, GAIN } from './bands';
import { type BandCurveState, sampleCurveDb, sampleSingleBandDb } from './eqCurve';
import type { BandState } from './useBands';

// ZeroEQ's spectrum editor (SpectrumEditor.tsx) on the phone: the Pre / Post spectrum (FrameType
// 2, 256 log bins each), every band's fill, the summed curve and the band nodes. A finger on a
// node drags its frequency (x) and gain (y; the resonance of an HP / LP), a double-tap switches
// the band on / off. The ±dB span, Reset All and the Spectrum switch sit on top, as in the plugin.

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
const CURVE_SAMPLES = 384;
const SAMPLE_RATE = 48000;
/** Touch target around a node (the plugin uses 14 px for a mouse). */
const HIT_RADIUS_PX = 24;
const DOUBLE_TAP_MS = 320;
const NODE_RADIUS = 7;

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

interface SpectrumGraphProps {
  bands: readonly BandState[];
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
  disabled?: boolean;
}

export function SpectrumGraph({
  bands,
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
  disabled = false,
}: SpectrumGraphProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const eqDbMax = EQ_DB_RANGES[rangeIndex] ?? 12;

  const freqAxis = useMemo(() => {
    const a: number[] = [];
    for (let i = 0; i < CURVE_SAMPLES; i++) {
      a.push(HZ_MIN * (HZ_MAX / HZ_MIN) ** (i / (CURVE_SAMPLES - 1)));
    }
    return a;
  }, []);

  const states: BandCurveState[] = bands.map((b) => ({
    on: b.on,
    type: b.def.type,
    freqHz: b.freqHz,
    gainDb: b.gainDb,
    q: b.q,
    slopeDbPerOct: b.slopeDb,
  }));
  const signature = states
    .map(
      (s) =>
        `${s.on ? 1 : 0}:${s.freqHz.toFixed(2)}:${s.gainDb.toFixed(2)}:${s.q.toFixed(3)}:${s.slopeDbPerOct}`,
    )
    .join('|');
  // biome-ignore lint/correctness/useExhaustiveDependencies: `signature` is the content of `states`.
  const curves = useMemo(
    () => ({
      single: states.map((s) => sampleSingleBandDb(s, freqAxis, SAMPLE_RATE)),
      full: sampleCurveDb(states, freqAxis, SAMPLE_RATE),
    }),
    [signature, freqAxis],
  );

  // Everything the canvas draws, read by the frame loop without re-subscribing.
  const drawRef = useRef({ bands, curves, eqDbMax, showPre, showPost, selected, width, height });
  drawRef.current = { bands, curves, eqDbMax, showPre, showPost, selected, width, height };
  const lastSpectrumRef = useRef<Uint8Array | null>(null);
  const dirtyRef = useRef(true);
  dirtyRef.current = true;

  // One justified effect: redraws from the shared meter frame loop (external system) when the
  // spectrum or anything drawn changed.
  useEffect(() => {
    return subscribeMeterFrames(() => {
      const spectrum = latestSpectrum();
      if (!dirtyRef.current && spectrum === lastSpectrumRef.current) return;
      dirtyRef.current = false;
      lastSpectrumRef.current = spectrum;
      const canvas = canvasRef.current;
      if (canvas) draw(canvas, drawRef.current, spectrum, freqAxis);
    });
  }, [freqAxis]);

  // ---- touch: drag a node (freq + gain), double-tap toggles the band ----
  const dragRef = useRef<{ pointerId: number; band: number; begun: boolean } | null>(null);
  const lastTapRef = useRef<{ band: number; time: number } | null>(null);

  const nodeAt = (x: number, y: number, w: number, h: number): number | null => {
    let best: { i: number; d: number } | null = null;
    for (const b of bands) {
      const nx = hzToX(b.freqHz, w);
      const ny = eqDbToY(b.gainDb, h, eqDbMax);
      const d = Math.hypot(nx - x, ny - y);
      if (d <= HIT_RADIUS_PX && (!best || d < best.d)) best = { i: b.def.index, d };
    }
    return best?.i ?? null;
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
      bands[d.band].controls.freq.end();
      bands[d.band].controls.gain.end();
    }
  };

  return (
    <Box sx={{ position: 'relative', width, height, borderRadius: 1, overflow: 'hidden' }}>
      <canvas
        ref={canvasRef}
        aria-label="EQ curve and spectrum"
        style={{ display: 'block', width, height, touchAction: 'none' }}
        onPointerDown={(e) => {
          if (disabled || dragRef.current) return;
          const p = point(e);
          const band = nodeAt(p.x, p.y, p.w, p.h);
          if (band === null) return;
          onSelect(band);
          const now = performance.now();
          const last = lastTapRef.current;
          if (last && last.band === band && now - last.time < DOUBLE_TAP_MS) {
            lastTapRef.current = null;
            bands[band].controls.on.commit(bands[band].on ? 0 : 1);
            return;
          }
          lastTapRef.current = { band, time: now };
          e.currentTarget.setPointerCapture(e.pointerId);
          dragRef.current = { pointerId: e.pointerId, band, begun: false };
        }}
        onPointerMove={(e) => {
          const d = dragRef.current;
          if (!d || d.pointerId !== e.pointerId) return;
          const p = point(e);
          const b = bands[d.band];
          if (!d.begun) {
            d.begun = true;
            lastTapRef.current = null;
            b.controls.freq.begin();
            b.controls.gain.begin();
          }
          b.controls.freq.set(FREQ.toNorm(clamp(xToHz(p.x, p.w), 20, 20000)));
          b.controls.gain.set(GAIN.toNorm(yToEqDb(p.y, p.h, eqDbMax)));
        }}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onLostPointerCapture={endDrag}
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
    </Box>
  );
}

function OverlayButton({
  active = false,
  toggle = true,
  disabled = false,
  onClick,
  children,
}: {
  active?: boolean;
  /** A toggle reports its state to assistive tech; a plain action (Reset All) does not. */
  toggle?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <ButtonBase
      onClick={onClick}
      disabled={disabled}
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

interface DrawInput {
  bands: readonly BandState[];
  curves: { single: Float32Array[]; full: Float32Array };
  eqDbMax: number;
  showPre: boolean;
  showPost: boolean;
  selected: number | null;
  width: number;
  height: number;
}

function draw(
  canvas: HTMLCanvasElement,
  input: DrawInput,
  spectrum: Uint8Array | null,
  freqAxis: readonly number[],
) {
  const { bands, curves, eqDbMax, showPre, showPost, selected, width, height } = input;
  if (width <= 0 || height <= 0) return;
  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const pw = Math.round(width * dpr);
  const ph = Math.round(height * dpr);
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  ctx.fillStyle = '#15181b';
  ctx.fillRect(0, 0, width, height);

  // Grid: dB lines at quarters of the span, the 0 dB line, frequency lines and labels.
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 1;
  const step = eqDbMax / 4;
  for (const n of [-3, -2, -1, 1, 2, 3]) {
    const y = Math.round(eqDbToY(n * step, height, eqDbMax)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  const zeroY = Math.round(eqDbToY(0, height, eqDbMax)) + 0.5;
  ctx.beginPath();
  ctx.moveTo(0, zeroY);
  ctx.lineTo(width, zeroY);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.font = '10px "Red Hat Mono", monospace';
  ctx.textBaseline = 'bottom';
  for (const hz of FREQ_GRID) {
    const x = Math.round(hzToX(hz, width)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
    const label = FREQ_LABELS[hz];
    ctx.textAlign = hz === 20 ? 'left' : hz === 20000 ? 'right' : 'center';
    ctx.fillText(label, clamp(x, 3, width - 3), height - 3);
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (const db of [step * 2, -step * 2]) {
    const s = Number.isInteger(db) ? `${db}` : db.toFixed(1);
    ctx.fillText(db > 0 ? `+${s}` : s, 4, eqDbToY(db, height, eqDbMax));
  }

  // Spectrum: Pre and Post, filled with a fading gradient and outlined.
  if (spectrum && spectrum.length >= 512) {
    const bins = 256;
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, 'rgba(79,195,247,0.28)');
    grad.addColorStop(1, 'rgba(79,195,247,0.02)');
    const drawSpectrum = (offset: number, ghost: boolean) => {
      ctx.beginPath();
      ctx.moveTo(0, height);
      for (let i = 0; i < bins; i++) {
        const x = (i / (bins - 1)) * width;
        ctx.lineTo(x, specDbToY(spectrumByteToDb(spectrum[offset + i]), height));
      }
      ctx.lineTo(width, height);
      ctx.closePath();
      if (ghost) {
        ctx.fillStyle = 'rgba(255,255,255,0.05)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      } else {
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.strokeStyle = 'rgba(79,195,247,0.45)';
      }
      ctx.lineWidth = 1.1;
      ctx.stroke();
    };
    if (showPre) drawSpectrum(0, showPost);
    if (showPost) drawSpectrum(bins, false);
  }

  // Each band's own response, filled from the 0 dB line in its colour.
  for (let i = 0; i < bands.length; i++) {
    const b = bands[i];
    if (!b.on) continue;
    const single = curves.single[i];
    if (!single) continue;
    ctx.beginPath();
    ctx.moveTo(hzToX(freqAxis[0], width), zeroY);
    for (let j = 0; j < freqAxis.length; j++) {
      ctx.lineTo(hzToX(freqAxis[j], width), eqDbToY(single[j], height, eqDbMax));
    }
    ctx.lineTo(hzToX(freqAxis[freqAxis.length - 1], width), zeroY);
    ctx.closePath();
    ctx.fillStyle = `${b.def.color}38`;
    ctx.fill();
    ctx.strokeStyle = `${darkerHex(b.def.color, 0.25)}CC`;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // The summed curve.
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let i = 0; i < freqAxis.length; i++) {
    const x = hzToX(freqAxis[i], width);
    const y = eqDbToY(curves.full[i], height, eqDbMax);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Nodes: faded when the band is off; the selected one larger with a halo.
  for (const b of bands) {
    const x = hzToX(b.freqHz, width);
    const y = eqDbToY(b.gainDb, height, eqDbMax);
    const isSelected = b.def.index === selected;
    const r = isSelected ? NODE_RADIUS + 2 : NODE_RADIUS;
    ctx.save();
    ctx.globalAlpha = b.on ? 1 : 0.4;
    if (isSelected) {
      ctx.beginPath();
      ctx.arc(x, y, r + 5, 0, Math.PI * 2);
      ctx.fillStyle = `${b.def.color}44`;
      ctx.fill();
    }
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = b.def.color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.lineWidth = isSelected ? 1.6 : 1;
    ctx.stroke();
    ctx.restore();
  }
}
