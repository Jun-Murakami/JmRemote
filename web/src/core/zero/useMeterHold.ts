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

/**
 * A peak-hold read-out written straight into a text element: offer() keeps the highest value and
 * writes its text only when the shown text changes; reset() starts afresh. No React state.
 */
export class HoldText {
  private el: { textContent: string | null } | null = null;
  private shown: string | null = null;
  private hold: number;

  constructor(
    private readonly floorDb: number,
    private format: (db: number) => string,
  ) {
    this.hold = floorDb;
  }

  attach(el: { textContent: string | null } | null): void {
    this.el = el;
    this.shown = null;
    this.show();
  }

  setFormat(format: (db: number) => string): void {
    this.format = format;
  }

  offer(value: number): void {
    if (!(value > this.hold)) return;
    this.hold = value;
    this.show();
  }

  reset(): void {
    this.hold = this.floorDb;
    this.show();
  }

  private show(): void {
    if (!this.el) return;
    const text = this.format(this.hold);
    if (text === this.shown) return;
    this.shown = text;
    this.el.textContent = text;
  }
}

/**
 * The peak-hold read-out without React state: `ref` goes on the text element and the hold is
 * written into it (HoldText). Meter frames never re-render the column around it. `format` turns
 * the hold into the text; `reset` starts holding afresh.
 */
export function useMeterHoldText(
  read: MeterReader,
  floorDb: number,
  format: (db: number) => string,
): { ref: (el: HTMLElement | null) => void; reset: () => void } {
  const readRef = useRef(read);
  readRef.current = read;
  const holdRef = useRef<HoldText | null>(null);
  holdRef.current ??= new HoldText(floorDb, format);
  const hold = holdRef.current;
  hold.setFormat(format);

  const ref = useCallback((el: HTMLElement | null) => hold.attach(el), [hold]);

  // One justified effect: subscribes to the shared meter frame loop (external system).
  useEffect(() => subscribeMeterFrames((levels) => hold.offer(readRef.current(levels))), [hold]);

  const reset = useCallback(() => hold.reset(), [hold]);
  return { ref, reset };
}
