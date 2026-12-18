import { safeTrackColor } from '../design';
import type { PublicInstanceInfo } from '../protocol/types';

export interface InstanceLabel {
  /** Large text: the track (or the plugin's own nickname); the plugin name when there is none. */
  primary: string;
  /** Small text under it. */
  secondary: string;
  /** The track or nickname alone, when the DAW or the plugin gave one. */
  track?: string;
  /** Valid `#rrggbb` track colour, if any. */
  trackColor?: string;
}

/**
 * How the phone names an instance. The DAW track comes first so that several instances of the
 * same plugin can be told apart at a glance; a nickname set inside the plugin wins over the track
 * name. Without either, the plugin name and its short id (`#7`) are shown.
 */
export function instanceLabel(info: PublicInstanceInfo): InstanceLabel {
  const track = info.nickname.trim() || info.trackName.trim() || undefined;
  const trackColor = safeTrackColor(info.trackColor);
  const pluginName = info.pluginName || info.pluginType;
  if (track) {
    return {
      primary: track,
      secondary: [pluginName, info.format].filter(Boolean).join(' ・ '),
      track,
      trackColor,
    };
  }
  return {
    primary: pluginName,
    secondary: [info.format, `#${info.instanceShortId}`].filter(Boolean).join(' ・ '),
    trackColor,
  };
}
