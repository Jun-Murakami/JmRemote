import { createContext, useContext, useMemo } from 'react';
import { latestSpectrum } from './zero/meterTicker';

// A plugin can contain several others (ZeroStrip: a chain of Gate, Comp, EQ and Limit). The phone
// shows each of them with the view it already has for the plugin of its own: inside an
// InstancePart, a view asks for 'THRESHOLD', 'grDb' or the spectrum as always and gets this part's
// 'GATE2_THRESHOLD', 's3.grDb' and spectrum.

export interface InstancePartScope {
  /** Put before every parameter ID the view uses. */
  paramPrefix: string;
  /** Put before every `meterLayout.levelFields` name the view uses. */
  levelPrefix: string;
  /** Which of the spectra in a FrameType 2 frame (each Pre 256 then Post 256 bytes) is this one's. */
  spectrumIndex: number;
}

const WHOLE_INSTANCE: InstancePartScope = { paramPrefix: '', levelPrefix: '', spectrumIndex: 0 };
const SPECTRUM_BYTES = 512;

const InstancePartContext = createContext<InstancePartScope>(WHOLE_INSTANCE);

/** Provider: `value` must be stable (useMemo) as for any context. */
export const InstancePart = InstancePartContext.Provider;

export function useInstancePart(): InstancePartScope {
  return useContext(InstancePartContext);
}

/**
 * Reads the latest spectrum: Pre then Post bytes (0..255 = -100..0 dB), or null before the first
 * one. Returns the same array until a new frame arrives. Call it from a subscribeMeterFrames
 * listener.
 */
export function useSpectrumReader(): () => Uint8Array | null {
  const { spectrumIndex } = useInstancePart();
  return useMemo(() => {
    let frame: Uint8Array | null = null;
    let part: Uint8Array | null = null;
    return () => {
      const latest = latestSpectrum();
      if (latest !== frame) {
        frame = latest;
        const start = spectrumIndex * SPECTRUM_BYTES;
        part =
          latest && latest.length >= start + SPECTRUM_BYTES
            ? latest.subarray(start, start + SPECTRUM_BYTES)
            : null;
      }
      return part;
    };
  }, [spectrumIndex]);
}
