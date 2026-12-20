// An operator's envelope graph (the plugin's EgGraph / OperatorEgGraph): the shape from AR / D1R /
// D1L / D2R / RR with a point per rate to drag. The grab areas are HTML boxes over the SVG
// (iOS Safari ignores touch-action on SVG shapes, so a drag there would scroll the panel).
import Box from '@mui/material/Box';
import { alpha, lighten } from '@mui/material/styles';
import { useId, useRef, useState } from 'react';
import type { ParamControl } from '../../../core';
import { usePanelStyle } from '../../synth80/editor/panel';
import { normOf, OP, OP_RANGES, type OpParam, type PanelOp, rawOf } from '../params';
import {
  applyEgDrag,
  buildEgPoints,
  EG_HANDLES,
  type EgHandle,
  type EgValues,
  HANDLE_KEYS,
  HANDLE_POINT,
} from './envelope';
import { useOpParam } from './parts';

const HANDLE_R = 4;
const HANDLE_HIT = 30;
const PAD = HANDLE_R + 1;
const TEXT_SOFT = '#a0a0a0';

const PARAM_OF: Record<keyof EgValues, OpParam> = {
  attackRate: OP.ATTACK_RATE,
  decay1Rate: OP.DECAY1_RATE,
  decay1Level: OP.DECAY1_LEVEL,
  decay2Rate: OP.DECAY2_RATE,
  releaseRate: OP.RELEASE_RATE,
};

const HANDLE_LABEL: Record<EgHandle, string> = {
  attack: 'AR',
  decay1: 'D1R and D1L',
  decay2: 'D2R',
  release: 'RR',
};

function useSize(): [(el: HTMLDivElement | null) => void, { w: number; h: number }] {
  const [size, setSize] = useState({ w: 200, h: 80 });
  const ro = useRef<ResizeObserver | null>(null);
  const measure = (el: HTMLDivElement | null) => {
    ro.current?.disconnect();
    ro.current = null;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      setSize((cur) => (cur.w === w && cur.h === h ? cur : { w, h }));
    });
    observer.observe(el);
    ro.current = observer;
  };
  return [measure, size];
}

export function EgGraph({ op }: { op: PanelOp }) {
  const { accent, locked } = usePanelStyle();
  const gradientId = useId();
  const [measure, { w: W, h: H }] = useSize();
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [active, setActive] = useState<EgHandle | null>(null);
  const controls: Record<keyof EgValues, ParamControl> = {
    attackRate: useOpParam(op, OP.ATTACK_RATE),
    decay1Rate: useOpParam(op, OP.DECAY1_RATE),
    decay1Level: useOpParam(op, OP.DECAY1_LEVEL),
    decay2Rate: useOpParam(op, OP.DECAY2_RATE),
    releaseRate: useOpParam(op, OP.RELEASE_RATE),
  };
  const raw = (key: keyof EgValues) => rawOf(OP_RANGES[PARAM_OF[key]], controls[key].param?.value);
  const values: EgValues = {
    attackRate: raw('attackRate'),
    decay1Rate: raw('decay1Rate'),
    decay1Level: raw('decay1Level'),
    decay2Rate: raw('decay2Rate'),
    releaseRate: raw('releaseRate'),
  };
  const disabled = locked || controls.attackRate.param === undefined;

  const plotW = Math.max(0, W - PAD * 2);
  const plotH = Math.max(0, H - PAD * 2);
  const points = buildEgPoints(values);
  const px = (x: number) => PAD + x * plotW;
  const py = (y: number) => PAD + (1 - y) * plotH;
  const outline = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${px(p.x)} ${py(p.y)}`).join(' ');
  const filled = `${outline} L ${px(points[points.length - 1].x)} ${py(0)} L ${px(0)} ${py(0)} Z`;
  const keyOff = points[3];

  const startDrag = (handle: EgHandle) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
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
    const base = { ...values };
    const keys = HANDLE_KEYS[handle];
    for (const key of keys) controls[key].begin();
    setActive(handle);
    const onMove = (ev: PointerEvent) => {
      const dx = plotW > 0 ? (ev.clientX - x0) / (plotW * k) : 0;
      const dy = plotH > 0 ? (ev.clientY - y0) / (plotH * k) : 0;
      const patch = applyEgDrag(base, handle, dx, dy);
      for (const [key, v] of Object.entries(patch) as [keyof EgValues, number][]) {
        controls[key].set(normOf(OP_RANGES[PARAM_OF[key]], v));
      }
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
      for (const key of keys) controls[key].end();
      setActive(null);
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', onUp);
  };

  return (
    <Box
      ref={(el: HTMLDivElement | null) => {
        boxRef.current = el;
        measure(el);
      }}
      sx={{
        position: 'relative',
        width: '100%',
        height: '100%',
        bgcolor: 'rgba(0,0,0,0.28)',
        borderRadius: 1,
      }}
    >
      <svg
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        aria-hidden="true"
        style={{ position: 'absolute', inset: 0, display: 'block', overflow: 'hidden' }}
      >
        <defs>
          <linearGradient
            id={gradientId}
            gradientUnits="userSpaceOnUse"
            x1={0}
            y1={py(1)}
            x2={0}
            y2={py(0)}
          >
            <stop offset="0%" stopColor={accent} stopOpacity={0.34} />
            <stop offset="100%" stopColor={accent} stopOpacity={0.02} />
          </linearGradient>
        </defs>
        {[0, 0.5, 1].map((level) => (
          <line
            key={level}
            x1={PAD}
            y1={py(level)}
            x2={W - PAD}
            y2={py(level)}
            stroke={alpha(TEXT_SOFT, 0.22)}
            strokeWidth={0.5}
            strokeDasharray={level === 0 ? undefined : '2 3'}
          />
        ))}
        <line
          x1={px(keyOff.x)}
          y1={py(1) - 4}
          x2={px(keyOff.x)}
          y2={py(0)}
          stroke={alpha(TEXT_SOFT, 0.5)}
          strokeWidth={0.6}
          strokeDasharray="1.5 2"
        />
        <text
          x={px(keyOff.x) + HANDLE_R + 4}
          y={py(1) + 3}
          fill={alpha(TEXT_SOFT, 0.7)}
          style={{ fontSize: 7, letterSpacing: '0.04em' }}
        >
          KEY OFF
        </text>
        <path d={filled} fill={`url(#${gradientId})`} />
        <path d={outline} fill="none" stroke={accent} strokeWidth={1.6} strokeLinejoin="round" />
        {EG_HANDLES.map((handle) => {
          const p = points[HANDLE_POINT[handle]];
          return (
            <circle
              key={handle}
              cx={px(p.x)}
              cy={py(p.y)}
              r={HANDLE_R}
              fill={active === handle ? accent : lighten(accent, 0.4)}
              stroke={accent}
              strokeWidth={1.2}
            />
          );
        })}
      </svg>
      {EG_HANDLES.map((handle) => {
        const p = points[HANDLE_POINT[handle]];
        return (
          <Box
            key={handle}
            role="slider"
            aria-label={`OP${op} ${HANDLE_LABEL[handle]}`}
            onPointerDown={startDrag(handle)}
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
              cursor: disabled ? 'default' : handle === 'decay1' ? 'move' : 'ew-resize',
              zIndex: 1,
            }}
            // Inline and a transform: the position changes on every frame of a drag (no layout).
            style={{ transform: `translate(${px(p.x)}px, ${py(p.y)}px)` }}
          />
        );
      })}
    </Box>
  );
}
