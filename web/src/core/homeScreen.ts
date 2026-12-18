// How the page is shown on the phone: a Home Screen app or a browser tab, and whether the
// Home Screen app still runs under the status bar.
//
// iOS records the status bar style when the icon is added. An icon added while the page still
// had `black-translucent` keeps running under the status bar, where iOS 26+ blurs the top of the
// screen (docs/05). Without the tag the page starts below the status bar and
// env(safe-area-inset-top) is 0, so a top inset in portrait means a stale icon.

import { useSyncExternalStore } from 'react';
import { isStandaloneApp } from './pairCode';

let probe: HTMLDivElement | null = null;

/** env(safe-area-inset-top) in CSS px, measured with a hidden fixed element. */
export function topInsetPx(): number {
  if (typeof document === 'undefined') return 0;
  if (!probe) {
    probe = document.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText =
      'position:fixed;top:0;left:0;width:0;height:env(safe-area-inset-top);visibility:hidden;pointer-events:none';
    document.body.appendChild(probe);
  }
  return Math.round(probe.getBoundingClientRect().height);
}

export interface DisplayInfo {
  standalone: boolean;
  portrait: boolean;
  topInset: number;
}

/** A top inset above this in portrait means the page runs under the status bar. */
const UNDER_STATUS_BAR_PX = 20;

/** The Home Screen icon was added with an older page that ran under the status bar. */
export function isStaleHomeScreenIcon(info: DisplayInfo): boolean {
  return info.standalone && info.portrait && info.topInset > UNDER_STATUS_BAR_PX;
}

let cached: DisplayInfo = { standalone: false, portrait: true, topInset: 0 };

function read(): DisplayInfo {
  const next: DisplayInfo = {
    standalone: isStandaloneApp(),
    portrait: window.innerHeight >= window.innerWidth,
    topInset: topInsetPx(),
  };
  if (
    next.standalone !== cached.standalone ||
    next.portrait !== cached.portrait ||
    next.topInset !== cached.topInset
  ) {
    cached = next;
  }
  return cached;
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener('resize', onChange);
  window.addEventListener('orientationchange', onChange);
  return () => {
    window.removeEventListener('resize', onChange);
    window.removeEventListener('orientationchange', onChange);
  };
}

export function useDisplayInfo(): DisplayInfo {
  return useSyncExternalStore(subscribe, read, () => cached);
}

/** Where an "Add to Home Screen" guide makes sense, and whose steps to show. */
export type HomeScreenPlatform = 'ios' | 'android';

/**
 * iPhone / iPad (iPadOS asks for desktop pages, so a touch Mac is an iPad) or Android; null on
 * a desktop browser. Pass the user agent and touch points to test it.
 */
export function homeScreenPlatform(
  userAgent: string = typeof navigator === 'undefined' ? '' : navigator.userAgent,
  maxTouchPoints: number = typeof navigator === 'undefined' ? 0 : navigator.maxTouchPoints,
): HomeScreenPlatform | null {
  if (/iPhone|iPad|iPod/.test(userAgent)) return 'ios';
  if (/Macintosh/.test(userAgent) && maxTouchPoints > 1) return 'ios';
  if (/Android/.test(userAgent)) return 'android';
  return null;
}

/**
 * The name the PC shows for this phone: the device and where the page runs, e.g.
 * "iPhone (Safari)" or "iPhone (Home Screen)". Safari and the Home Screen app keep separate
 * storage (two remembered entries), and the hub matches a re-paired phone to its old entry by
 * this name and its address, so the two must not share a name.
 */
export function describeDevice(
  userAgent: string = typeof navigator === 'undefined' ? '' : navigator.userAgent,
  maxTouchPoints: number = typeof navigator === 'undefined' ? 0 : navigator.maxTouchPoints,
  standalone: boolean = isStandaloneApp(),
): string {
  const platform = homeScreenPlatform(userAgent, maxTouchPoints);
  const device =
    platform === 'ios'
      ? /iPhone|iPod/.test(userAgent)
        ? 'iPhone'
        : 'iPad'
      : platform === 'android'
        ? 'Android'
        : 'Mobile Browser';
  if (standalone) return `${device} (Home Screen)`;
  if (platform === 'ios') {
    if (/CriOS/.test(userAgent)) return `${device} (Chrome)`;
    if (/FxiOS/.test(userAgent)) return `${device} (Firefox)`;
    if (/EdgiOS/.test(userAgent)) return `${device} (Edge)`;
    return `${device} (Safari)`;
  }
  if (platform === 'android') {
    if (/Firefox/.test(userAgent)) return 'Android (Firefox)';
    if (/SamsungBrowser/.test(userAgent)) return 'Android (Samsung Internet)';
    return 'Android (Chrome)';
  }
  return device;
}
