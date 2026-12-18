import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useRef } from 'react';

interface TouchFaderProps {
  label: string;
  value: number;
  defaultNorm: number;
  displayText: string;
  disabled?: boolean;
  accentColor?: string;
  onBegin: () => void;
  onChange: (norm: number) => void;
  onEnd: () => void;
}

/**
 * Mobile-first horizontal/touch fader:
 * - Strict pointerId tracking (safe for multi-touch)
 * - Custom double-tap reset (<300ms, <10px movement) avoiding iOS Safari zoom
 * - Synchronous end on pointerup / pointercancel / lostpointercapture
 */
export function TouchFader({
  label,
  value,
  defaultNorm,
  displayText,
  disabled = false,
  accentColor = '#4fc3f7',
  onBegin,
  onChange,
  onEnd,
}: TouchFaderProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const activePointerId = useRef<number | null>(null);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const downPosRef = useRef<{ x: number; y: number; moved: boolean }>({ x: 0, y: 0, moved: false });

  const normFromClientX = (clientX: number): number => {
    const el = trackRef.current;
    if (!el) return value;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return value;
    return Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  };

  const finishGesture = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    activePointerId.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    onEnd();
  };

  return (
    <Box sx={{ width: '100%', opacity: disabled ? 0.45 : 1 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.5 }}>
        <Typography variant="caption" sx={{ color: '#b0bec5', fontWeight: 600, letterSpacing: 0.4 }}>
          {label}
        </Typography>
        <Typography variant="caption" className="mono" sx={{ color: '#e6eef2', fontWeight: 600 }}>
          {displayText}
        </Typography>
      </Box>
      <Box
        ref={trackRef}
        onPointerDown={(e) => {
          if (disabled || activePointerId.current !== null) return;
          const now = Date.now();
          const prevTap = lastTapRef.current;
          if (
            prevTap &&
            now - prevTap.time < 300 &&
            Math.hypot(e.clientX - prevTap.x, e.clientY - prevTap.y) < 10
          ) {
            lastTapRef.current = null;
            onBegin();
            onChange(defaultNorm);
            onEnd();
            return;
          }
          downPosRef.current = { x: e.clientX, y: e.clientY, moved: false };
          activePointerId.current = e.pointerId;
          e.currentTarget.setPointerCapture(e.pointerId);
          onBegin();
          onChange(normFromClientX(e.clientX));
        }}
        onPointerMove={(e) => {
          if (activePointerId.current !== e.pointerId) return;
          if (
            Math.hypot(e.clientX - downPosRef.current.x, e.clientY - downPosRef.current.y) >= 10
          ) {
            downPosRef.current.moved = true;
          }
          onChange(normFromClientX(e.clientX));
        }}
        onPointerUp={(e) => {
          if (activePointerId.current === e.pointerId && !downPosRef.current.moved) {
            lastTapRef.current = { time: Date.now(), x: e.clientX, y: e.clientY };
          }
          finishGesture(e);
        }}
        onPointerCancel={finishGesture}
        onLostPointerCapture={finishGesture}
        sx={{
          position: 'relative',
          height: 44,
          borderRadius: 1.5,
          bgcolor: '#14191c',
          border: '1px solid #303a40',
          overflow: 'hidden',
          touchAction: 'none',
          userSelect: 'none',
          WebkitUserSelect: 'none',
          WebkitTouchCallout: 'none',
          cursor: disabled ? 'default' : 'ew-resize',
        }}
      >
        <Box
          sx={{
            position: 'absolute',
            inset: 0,
            width: `${Math.round(value * 1000) / 10}%`,
            bgcolor: accentColor,
            opacity: 0.28,
            pointerEvents: 'none',
          }}
        />
        <Box
          sx={{
            position: 'absolute',
            top: 4,
            bottom: 4,
            left: `calc(${Math.round(value * 1000) / 10}% - 3px)`,
            width: 6,
            borderRadius: 1,
            bgcolor: accentColor,
            pointerEvents: 'none',
          }}
        />
      </Box>
    </Box>
  );
}
