import { safeTrackColor } from '../design';
import type { PublicInstanceInfo } from '../protocol/types';

export interface InstanceLabel {
  /** Large text: the track (or the plugin's own nickname), or "(No Track Name #7)". */
  primary: string;
  /** True when `primary` is the "(No Track Name #n)" placeholder (shown muted). */
  placeholder: boolean;
  /** The hub's short id as shown to the user, e.g. `#7`. */
  shortId: string;
  /** Small text under it: plugin name and format. */
  secondary: string;
  /** Valid `#rrggbb` track colour, if any. */
  trackColor?: string;
}

/**
 * How the phone names an instance. The DAW track comes first so that several instances of the
 * same plugin can be told apart at a glance; a nickname set inside the plugin wins over the track
 * name. When the DAW gives no name (or an empty one), the card says so and adds the short id the
 * hub assigns (`#7`), which is unique while the hub runs.
 */
export function instanceLabel(info: PublicInstanceInfo): InstanceLabel {
  const track = info.nickname.trim() || info.trackName.trim();
  const shortId = `#${info.instanceShortId}`;
  return {
    primary: track || `(No Track Name ${shortId})`,
    placeholder: !track,
    shortId,
    secondary: [info.pluginName || info.pluginType, info.format].filter(Boolean).join(' ・ '),
    trackColor: safeTrackColor(info.trackColor),
  };
}
