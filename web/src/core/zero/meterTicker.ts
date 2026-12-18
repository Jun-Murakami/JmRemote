// One requestAnimationFrame loop for every meter on screen: each subscriber gets the latest
// FrameType 1 levels once per frame. The loop runs only while someone listens and the page is
// visible (a hidden tab stops it; it resumes on visibilitychange).

import { meterSink } from '../store/remoteStore';

export type LevelFrame = Float32Array | null;
type Listener = (levels: LevelFrame) => void;

const listeners = new Set<Listener>();
let rafId: number | null = null;
let visibilityHooked = false;

function frame() {
  rafId = null;
  if (document.hidden || listeners.size === 0) return;
  const levels = meterSink.latestLevels;
  for (const listener of listeners) listener(levels);
  rafId = window.requestAnimationFrame(frame);
}

function start() {
  if (rafId === null && listeners.size > 0 && !document.hidden) {
    rafId = window.requestAnimationFrame(frame);
  }
}

/**
 * The latest FrameType 2 (Spectrum256) frame: Pre then Post bytes (0..255 = -100..0 dB, see
 * spectrumByteToDb), or null before the first one. Read it from a subscribeMeterFrames listener.
 */
export function latestSpectrum(): Uint8Array | null {
  return meterSink.latestSpectrum;
}

/** Calls `listener` on every animation frame until the returned function is called. */
export function subscribeMeterFrames(listener: Listener): () => void {
  if (!visibilityHooked) {
    visibilityHooked = true;
    document.addEventListener('visibilitychange', start);
  }
  listeners.add(listener);
  start();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && rafId !== null) {
      window.cancelAnimationFrame(rafId);
      rafId = null;
    }
  };
}

/**
 * Calls `listener` with every level frame as it arrives, until the returned function is called.
 * Unlike subscribeMeterFrames (latest frame, once per animation frame) no frame is skipped: for
 * data spread over consecutive frames, such as waveform slices.
 */
export function subscribeLevelFrames(listener: (levels: Float32Array) => void): () => void {
  meterSink.frameListeners.add(listener);
  return () => {
    meterSink.frameListeners.delete(listener);
  };
}
