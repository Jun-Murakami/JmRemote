import type { JsonObject, TinyVuState } from '../../protocol/types';

/**
 * TinyVU's product state out of `instance.snapshot.state` (see TinyVuState in the protocol
 * schema). The field is checked instead of trusted: a missing or malformed value means stereo,
 * the plugin's default bus.
 */
export function readTinyVuState(state: JsonObject | null | undefined): TinyVuState {
  const n = state?.numChannels;
  return { numChannels: n === 1 ? 1 : 2 };
}
