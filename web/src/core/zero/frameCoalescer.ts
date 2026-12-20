import { useEffect, useRef } from 'react';

export interface FrameCoalescer {
  /** Keeps `value`; it is applied on the next animation frame (only the last one of a frame). */
  set(value: number): void;
  /** Applies a pending value now (call it before ending the gesture). */
  flush(): void;
  /** Drops a pending value. */
  cancel(): void;
}

/**
 * Applies the latest value at most once per animation frame. A finger can report moves faster
 * than the screen draws (120 Hz touch, several events per frame); each applied value re-renders
 * the control and goes to the store, so only the last one in a frame is used.
 */
export function createFrameCoalescer(apply: () => (value: number) => void): FrameCoalescer {
  let pending: number | null = null;
  let frame = 0;
  const run = () => {
    const v = pending;
    pending = null;
    if (v !== null) apply()(v);
  };
  return {
    set(value) {
      pending = value;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        run();
      });
    },
    flush() {
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
      run();
    },
    cancel() {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      pending = null;
    },
  };
}

/** createFrameCoalescer for a control: always applies through the latest `apply`. */
export function useFrameCoalescer(apply: (value: number) => void): FrameCoalescer {
  const applyRef = useRef(apply);
  applyRef.current = apply;
  const coalescer = useRef<FrameCoalescer | null>(null);
  coalescer.current ??= createFrameCoalescer(() => applyRef.current);
  const c = coalescer.current;
  // One justified effect: drops a frame still waiting when the control goes away.
  useEffect(() => () => c.cancel(), [c]);
  return c;
}
