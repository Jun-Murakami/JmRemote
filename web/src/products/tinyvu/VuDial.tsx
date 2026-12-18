import { type CSSProperties, useCallback, useEffect, useId, useRef } from 'react';
import { subscribeMeterFrames } from '../../core';
import {
  angleToPosition,
  peakLampIntensity,
  positionToAngle,
  targetAngle,
  VU_CLIP_ANGLE,
  VU_MIN_ANGLE,
  VuBallistics,
} from './vu';

// One VU dial, drawn as in the TinyVU plugin (webui/src/components/VUMeter.tsx: the SVG scale,
// the needle and the peak lamp, same coordinates and colours). Needle and lamp are written to the
// DOM on every animation frame from the shared meter loop, without React renders.

export type VuThemeName = 'dark' | 'light';

interface VuColors {
  needle: string;
  label: string;
  background: string;
}

const THEMES: Record<VuThemeName, VuColors> = {
  dark: { needle: '#ff6b6b', label: '#888888', background: '#1a1a1a' },
  light: { needle: '#d32f2f', label: '#444444', background: '#faf3e0' },
};

// Base geometry of one meter (the plugin's BASE_* constants): the visible box is 200 × 110, the
// SVG is drawn 120 high and its top 10 is cropped, the needle pivots 90 below the box.
export const VU_BASE_WIDTH = 200;
export const VU_BASE_HEIGHT = 110;
const BASE_SVG_HEIGHT = 120;
const BASE_NEEDLE_BOTTOM_OFFSET = -90;
const BASE_NEEDLE_LENGTH = 1.3 * BASE_SVG_HEIGHT;
const VIEWBOX_MIN_Y = 20;
const VIEWBOX_HEIGHT = 100;

const LAMP_ON = '#ff6b6b';
const LAMP_OFF = '#6a6a6a';
const LAMP_RING = 'rgba(255, 255, 255, 0.45)';

const SCALE_MARKS = [
  { vu: -25, angle: -25, main: true },
  { vu: -20, angle: -23, main: false },
  { vu: -10, angle: -16, main: false },
  { vu: -7, angle: -12, main: false },
  { vu: -5, angle: -8, main: false },
  { vu: -3, angle: -3, main: false },
  { vu: -2, angle: 0, main: false },
  { vu: -1, angle: 3.5, main: false },
  { vu: 0, angle: 8, main: true },
  { vu: 1, angle: 13, main: false },
  { vu: 2, angle: 18, main: false },
  { vu: 3, angle: 25, main: true },
];

const SCALE_LABELS = [
  { vu: -20, angle: -23 },
  { vu: -10, angle: -16 },
  { vu: -7, angle: -12 },
  { vu: -5, angle: -8 },
  { vu: -3, angle: -3 },
  { vu: -2, angle: 0 },
  { vu: -1, angle: 3.5 },
  { vu: 0, angle: 8 },
  { vu: 1, angle: 13 },
  { vu: 2, angle: 18 },
  { vu: 3, angle: 25 },
];

const JOST = '"Jost", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
const MONO = '"Red Hat Mono", ui-monospace, Menlo, Consolas, monospace';

function rgba(hex: string, alpha: number): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return hex;
  return `rgba(${Number.parseInt(m[1], 16)}, ${Number.parseInt(m[2], 16)}, ${Number.parseInt(m[3], 16)}, ${alpha})`;
}

function brighten(hex: string, factor: number): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return hex;
  const c = (v: string) => Math.min(255, Math.round(Number.parseInt(v, 16) * factor));
  return `rgba(${c(m[1])}, ${c(m[2])}, ${c(m[3])}, 1)`;
}

function polar(cx: number, cy: number, r: number, deg: number) {
  const rad = (deg * Math.PI) / 180;
  return { x: cx + Math.sin(rad) * r, y: cy - Math.cos(rad) * r };
}

function arcPath(cx: number, cy: number, r: number, start: number, end: number): string {
  const a = polar(cx, cy, r, start);
  const b = polar(cx, cy, r, end);
  return `M ${a.x} ${a.y} A ${r} ${r} 0 0 1 ${b.x} ${b.y}`;
}

function ringSector(cx: number, cy: number, rIn: number, rOut: number, start: number, end: number) {
  const p1 = polar(cx, cy, rOut, start);
  const p2 = polar(cx, cy, rOut, end);
  const p3 = polar(cx, cy, rIn, end);
  const p4 = polar(cx, cy, rIn, start);
  return `M ${p1.x} ${p1.y} A ${rOut} ${rOut} 0 0 1 ${p2.x} ${p2.y} L ${p3.x} ${p3.y} A ${rIn} ${rIn} 0 0 0 ${p4.x} ${p4.y} Z`;
}

function lampStyle(lamp: HTMLDivElement, intensity: number) {
  if (intensity <= 0.001) {
    lamp.style.backgroundColor = LAMP_OFF;
    lamp.style.boxShadow = 'none';
  } else {
    lamp.style.backgroundColor = rgba(LAMP_ON, 0.2 + intensity * 0.8);
    lamp.style.boxShadow = `0 0 ${10 + intensity * 6}px ${rgba(LAMP_ON, 0.3 + intensity * 0.4)}`;
  }
}

export interface VuDialProps {
  /** Index of this channel's level (dBFS) in the meter frames; undefined = no signal. */
  levelIndex: number | undefined;
  /** 0 VU in dBFS (the REFERENCE_LEVEL parameter). */
  referenceDb: number;
  width: number;
  height: number;
  theme: VuThemeName;
  /** "L" / "R" in the top left corner (stereo only). */
  channelLabel?: string;
}

export function VuDial({
  levelIndex,
  referenceDb,
  width,
  height,
  theme,
  channelLabel,
}: VuDialProps) {
  const gradientId = useId();
  const needleRef = useRef<HTMLDivElement | null>(null);
  const lampRef = useRef<HTMLDivElement | null>(null);
  const lastClipMsRef = useRef<number | null>(null);
  // Latest props for the frame callback (written in an effect, never during render).
  const inputRef = useRef({ levelIndex, referenceDb });
  useEffect(() => {
    inputRef.current = { levelIndex, referenceDb };
  }, [levelIndex, referenceDb]);

  // One justified effect: the needle follows the shared meter frame loop (external system).
  useEffect(() => {
    const ballistics = new VuBallistics();
    let lastMs: number | null = null;
    return subscribeMeterFrames((levels) => {
      const now = performance.now();
      const dt = lastMs === null ? 0 : (now - lastMs) / 1000;
      lastMs = now;
      const { levelIndex: index, referenceDb: ref } = inputRef.current;
      const raw = index === undefined || levels === null ? undefined : levels[index];
      const target = targetAngle(raw === undefined ? null : raw, ref);
      const angle = positionToAngle(ballistics.process(angleToPosition(target), dt));
      const needle = needleRef.current;
      if (needle) needle.style.transform = `translateX(-50%) rotate(${angle}deg)`;
      if (angle >= VU_CLIP_ANGLE) lastClipMsRef.current = now;
      const lamp = lampRef.current;
      if (lamp) {
        const since = lastClipMsRef.current === null ? null : now - lastClipMsRef.current;
        lampStyle(lamp, peakLampIntensity(since));
      }
    });
  }, []);

  // Tap the lamp to put it out at once (held or fading), as in the plugin.
  const resetLamp = useCallback(() => {
    lastClipMsRef.current = null;
    if (lampRef.current) lampStyle(lampRef.current, 0);
  }, []);

  const scaleX = width / VU_BASE_WIDTH;
  const scaleY = height / VU_BASE_HEIGHT;
  const minScale = Math.min(scaleX, scaleY);
  const colors = THEMES[theme];
  const label = colors.label;
  const derived = {
    scaleSub: rgba(label, 0.65),
    vuLogo: rgba(label, 0.4),
    warningZone: rgba(colors.needle, 0.35),
    innerArc: rgba(label, 0.5),
    insetShadow: theme === 'dark' ? 'rgba(0,0,0,0.7)' : 'rgba(0,0,0,0.55)',
    shadow: theme === 'dark' ? 'rgba(0,0,0,0.4)' : 'rgba(0,0,0,0.25)',
    border: theme === 'dark' ? '#2a2a2a' : '#3a2515',
  };
  const background =
    theme === 'light'
      ? 'radial-gradient(ellipse 110% 120% at 50% 35%, #faf3e0 0%, #f0dcae 38%, #b8895c 78%, #5a361e 95%, #36200f 100%)'
      : `linear-gradient(135deg, ${brighten(colors.background, 1.3)} 0%, ${colors.background} 50%, ${brighten(colors.background, 1.3)} 100%)`;

  // The needle pivot in SVG units (the plugin's dialCenterY).
  const svgHeightPx = BASE_SVG_HEIGHT * scaleY;
  const svgTopPx = (VU_BASE_HEIGHT - BASE_SVG_HEIGHT) * scaleY;
  const needleBottomPx = BASE_NEEDLE_BOTTOM_OFFSET * scaleY;
  const pivotFromSvgTopPx = VU_BASE_HEIGHT * scaleY + Math.abs(needleBottomPx) - svgTopPx;
  const cy = VIEWBOX_MIN_Y + pivotFromSvgTopPx * (VIEWBOX_HEIGHT / Math.max(1, svgHeightPx));

  const wrapper: CSSProperties = {
    position: 'relative',
    width,
    height,
    background,
    borderRadius: 6 * minScale,
    boxShadow: `inset 0 2px 6px ${derived.insetShadow}, inset 0 -1px 2px ${derived.shadow}`,
    overflow: 'hidden',
    border: `1px solid ${derived.border}`,
    fontFamily: MONO,
    flexShrink: 0,
  };
  const lampSize = 10 * minScale;
  const lampHit = Math.max(40, lampSize * 3);

  return (
    <div style={wrapper}>
      <svg
        style={{
          position: 'absolute',
          left: 0,
          width: '100%',
          height: `${(BASE_SVG_HEIGHT / VU_BASE_HEIGHT) * 100}%`,
          top: `${((VU_BASE_HEIGHT - BASE_SVG_HEIGHT) / VU_BASE_HEIGHT) * 100}%`,
        }}
        viewBox="20 20 160 100"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#4CAF50" />
            <stop offset="70%" stopColor="#FFC107" />
            <stop offset="100%" stopColor={colors.needle} />
          </linearGradient>
        </defs>
        <path d={ringSector(100, cy, 124, 132, 8, 25)} fill={derived.warningZone} stroke="none" />
        <path
          d={arcPath(100, cy, 124, -25, 25)}
          fill="none"
          stroke={derived.innerArc}
          strokeWidth={1.5}
        />
        <text
          x={100}
          y={210}
          fill={derived.vuLogo}
          fontSize={18}
          fontFamily={MONO}
          textAnchor="middle"
          letterSpacing={2}
          transform="scale(1, 0.5)"
        >
          VU
        </text>
        {channelLabel && (
          <text
            x={26}
            y={90}
            fill={derived.vuLogo}
            fontSize={20}
            fontFamily={JOST}
            textAnchor="start"
            letterSpacing={2}
            transform="scale(1, 0.5)"
          >
            {channelLabel}
          </text>
        )}
        {SCALE_MARKS.map((mark) => {
          const length = mark.main ? 18 : 12;
          const outer = polar(100, cy, 137, mark.angle);
          const inner = polar(100, cy, 137 - length, mark.angle);
          return (
            <line
              key={`mark-${mark.vu}`}
              x1={outer.x}
              y1={outer.y}
              x2={inner.x}
              y2={inner.y}
              stroke={mark.vu <= 0 ? derived.scaleSub : colors.needle}
              strokeWidth={mark.main ? 1.5 : 1}
            />
          );
        })}
        {SCALE_LABELS.map((mark) => {
          const p = polar(100, cy + 20, 137, mark.angle);
          return (
            <text
              key={`label-${mark.vu}`}
              x={p.x}
              y={p.y - 22}
              fill={mark.vu <= 0 ? label : colors.needle}
              fontSize={mark.vu === 0 ? '10' : '9'}
              fontFamily={JOST}
              textAnchor="middle"
            >
              {Math.abs(mark.vu)}
            </text>
          );
        })}
        {(() => {
          const minus = polar(100, cy + 10, 145, -28);
          const plus = polar(100, cy + 10, 145, 28);
          return (
            <>
              <text x={minus.x} y={minus.y} fill={label} fontSize="12" textAnchor="middle">
                -
              </text>
              <text x={plus.x} y={plus.y} fill={colors.needle} fontSize="12" textAnchor="middle">
                +
              </text>
            </>
          );
        })()}
      </svg>
      <div
        ref={needleRef}
        style={{
          position: 'absolute',
          bottom: `${needleBottomPx}px`,
          left: '50%',
          width: Math.max(1, Math.round(scaleX)),
          height: `${BASE_NEEDLE_LENGTH * scaleY}px`,
          backgroundColor: colors.needle,
          transformOrigin: 'bottom center',
          transform: `translateX(-50%) rotate(${VU_MIN_ANGLE}deg)`,
          boxShadow: `0 0 6px ${rgba(colors.needle, 0.5)}`,
          willChange: 'transform',
        }}
      />
      {/* The lamp is 10 base px; the tap target around it is finger-sized. */}
      <button
        type="button"
        aria-label="Reset peak indicator"
        onClick={resetLamp}
        style={{
          position: 'absolute',
          top: 12 * scaleY + lampSize / 2 - lampHit / 2,
          right: 12 * scaleX + lampSize / 2 - lampHit / 2,
          width: lampHit,
          height: lampHit,
          padding: 0,
          border: 'none',
          background: 'transparent',
          cursor: 'pointer',
          zIndex: 10,
          WebkitTapHighlightColor: 'transparent',
        }}
      >
        <div
          ref={lampRef}
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            width: lampSize,
            height: lampSize,
            transform: 'translate(-50%, -50%)',
            borderRadius: '50%',
            backgroundColor: LAMP_OFF,
            border: `1px solid ${LAMP_RING}`,
          }}
        />
      </button>
    </div>
  );
}
