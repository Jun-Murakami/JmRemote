import type { JsonObject, MixCompareState, MixCompareTrack } from '../../protocol/types';

/**
 * Reads MixCompare's product state out of `instance.snapshot.state` (after any `state.update`
 * patches were merged in). On the wire that field is an opaque JsonObject, so this checks each
 * field and falls back to an empty value instead of trusting a cast: receivers stay lenient
 * (docs/02-protocol.md §7) and a malformed field must not crash the view.
 */
export function readMixCompareState(state: JsonObject | null | undefined): MixCompareState {
  const activeTrackId = typeof state?.activeTrackId === 'string' ? state.activeTrackId : '';
  const durationSec = typeof state?.durationSec === 'number' ? state.durationSec : 0;
  const playlist = Array.isArray(state?.playlist) ? state.playlist.filter(isMixCompareTrack) : [];
  return { activeTrackId, durationSec, playlist };
}

function isMixCompareTrack(value: unknown): value is MixCompareTrack {
  if (typeof value !== 'object' || value === null) return false;
  const t = value as Record<string, unknown>;
  return (
    typeof t.id === 'string' && typeof t.title === 'string' && typeof t.durationSec === 'number'
  );
}
