import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFrameCoalescer } from '../zero/frameCoalescer';
import { HoldText } from '../zero/useMeterHold';

describe('frame coalescer (one applied move per animation frame)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('applies only the last value of a frame, and flushes before a gesture ends', () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      frames[id - 1] = () => {};
    });
    const applied: number[] = [];
    const c = createFrameCoalescer(() => (v) => applied.push(v));
    c.set(0.1);
    c.set(0.2);
    c.set(0.3);
    expect(applied).toEqual([]);
    expect(frames).toHaveLength(1);
    frames[0](0);
    expect(applied).toEqual([0.3]);
    c.set(0.4);
    c.flush(); // the gesture ends before the frame: applied now, and the frame does nothing
    expect(applied).toEqual([0.3, 0.4]);
    frames[1](0);
    expect(applied).toEqual([0.3, 0.4]);
    c.set(0.5);
    c.cancel();
    frames[2]?.(0);
    expect(applied).toEqual([0.3, 0.4]);
  });
});

describe('hold read-out text', () => {
  it('writes the highest value, only when the text changes, and resets', () => {
    const el = { textContent: null as string | null };
    let writes = 0;
    const tracked = {
      get textContent() {
        return el.textContent;
      },
      set textContent(t: string | null) {
        writes++;
        el.textContent = t;
      },
    };
    const hold = new HoldText(-30, (db) => (db <= -30 ? '-∞' : db.toFixed(1)));
    hold.attach(tracked);
    expect(el.textContent).toBe('-∞');
    hold.offer(-12.04);
    hold.offer(-20); // lower: kept
    hold.offer(-12.01); // same text
    expect(el.textContent).toBe('-12.0');
    expect(writes).toBe(2);
    hold.offer(-6);
    expect(el.textContent).toBe('-6.0');
    hold.reset();
    expect(el.textContent).toBe('-∞');
  });
});
