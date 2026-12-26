import { safeTrackColor } from '../design';
import type { PublicInstanceInfo } from '../protocol/types';

export interface InstanceLabel {
  /** Plugin name: the large text of an instance card. */
  pluginName: string;
  /** The preset a synth has loaded (not on other products). */
  presetName?: string;
  /** The DAW track (or the plugin's own nickname), or "(No Track Name #7)". */
  track: string;
  /** True when `track` is the "(No Track Name #n)" placeholder (shown in italics). */
  placeholder: boolean;
  /** The hub's short id as shown to the user, e.g. `#7`. */
  shortId: string;
  /** Plugin format, e.g. `VST3` (may be empty). */
  format: string;
  /** Valid `#rrggbb` track colour, if any. */
  trackColor?: string;
}

/**
 * How the phone names an instance: the plugin name, then the DAW track and the format under it,
 * so several instances of one plugin can be told apart at a glance. A nickname set inside the
 * plugin wins over the track name. When the DAW gives no name (or an empty one), the label says so
 * and adds the short id the hub assigns (`#7`, unique while the hub runs); the long instance id is
 * never shown.
 */
export function instanceLabel(info: PublicInstanceInfo): InstanceLabel {
  const track = info.nickname.trim() || info.trackName.trim();
  const shortId = `#${info.instanceShortId}`;
  return {
    pluginName: info.pluginName || info.pluginType,
    presetName: info.presetName || undefined,
    track: track || `(No Track Name ${shortId})`,
    placeholder: !track,
    shortId,
    format: info.format,
    trackColor: safeTrackColor(info.trackColor),
  };
}
