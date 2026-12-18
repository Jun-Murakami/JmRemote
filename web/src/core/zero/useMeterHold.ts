import { useCallback, useEffect, useRef, useState } from 'react';
import { type LevelFrame, subscribeMeterFrames } from './meterTicker';

/** Reads one dB value out of a level frame (return the floor when the field is missing). */
export type MeterReader = (levels: LevelFrame) => number;

/** Read-outs change at most this often, so holding a peak does not re-render every frame. */
const HOLD_RENDER_INTERVAL_MS = 100;

/**
 * The highest value `read` has returned since the last reset: the peak-hold read-out under a
 * Zero series meter (tap it to reset). `read` may change between renders; the latest one is used.
 */
export function useMeterHold(
  read: MeterReader,
  floorDb: number,
): { hold: number; reset: () => void } {
  const [hold, setHold] = useState(floorDb);
  const holdRef = useRef(floorDb);
  const readRef = useRef(read);
  const lastRenderRef = useRef(0);
  const catchUpRef = useRef<number | null>(null);
  readRef.current = read;

  // One justified effect: subscribes to the shared meter frame loop (external system).
  useEffect(() => {
    const unsubscribe = subscribeMeterFrames((levels) => {
      const value = readRef.current(levels);
      if (!(value > holdRef.current)) return;
      holdRef.current = value;
      const now = performance.now();
      if (now - lastRenderRef.current >= HOLD_RENDER_INTERVAL_MS) {
        lastRenderRef.current = now;
        setHold(value);
      } else if (catchUpRef.current === null) {
        // Catch up shortly so the last peak of a burst is shown.
        catchUpRef.current = window.setTimeout(() => {
          catchUpRef.current = null;
          lastRenderRef.current = performance.now();
          setHold(holdRef.current);
        }, HOLD_RENDER_INTERVAL_MS);
      }
    });
    return () => {
      unsubscribe();
      if (catchUpRef.current !== null) window.clearTimeout(catchUpRef.current);
      catchUpRef.current = null;
    };
  }, []);

  const reset = useCallback(() => {
    holdRef.current = floorDb;
    setHold(floorDb);
  }, [floorDb]);

  return { hold, reset };
}

/**
 * The current value of `read`, refreshed at most every 100 ms: for read-outs the plugin computes
 * itself (e.g. MixCompare's Momentary hold), which only need to follow, not to hold.
 */
export function useMeterValue(read: MeterReader, floorDb: number): number {
  const [value, setValue] = useState(floorDb);
  const readRef = useRef(read);
  const lastRef = useRef({ time: 0, value: floorDb });
  readRef.current = read;

  // One justified effect: subscribes to the shared meter frame loop (external system).
  useEffect(
    () =>
      subscribeMeterFrames((levels) => {
        const now = performance.now();
        const last = lastRef.current;
        if (now - last.time < HOLD_RENDER_INTERVAL_MS) return;
        const next = readRef.current(levels);
        if (Math.abs(next - last.value) < 0.05) return;
        lastRef.current = { time: now, value: next };
        setValue(next);
      }),
    [],
  );
  return value;
}
