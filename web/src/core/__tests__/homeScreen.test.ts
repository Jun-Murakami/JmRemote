import { describe, expect, it } from 'vitest';
import { describeDevice, homeScreenPlatform, isStaleHomeScreenIcon } from '../homeScreen';

describe('isStaleHomeScreenIcon', () => {
  it('flags a Home Screen app that still runs under the status bar in portrait', () => {
    expect(isStaleHomeScreenIcon({ standalone: true, portrait: true, topInset: 59 })).toBe(true);
  });

  it('accepts a Home Screen app that starts below the status bar', () => {
    expect(isStaleHomeScreenIcon({ standalone: true, portrait: true, topInset: 0 })).toBe(false);
  });

  it('ignores browser tabs and landscape (no top inset to judge by)', () => {
    expect(isStaleHomeScreenIcon({ standalone: false, portrait: true, topInset: 59 })).toBe(false);
    expect(isStaleHomeScreenIcon({ standalone: true, portrait: false, topInset: 0 })).toBe(false);
  });
});

describe('homeScreenPlatform', () => {
  const iPhone =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
  const iPadDesktop =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';
  const android =
    'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
  const windows =
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

  it('tells iPhone, iPad (desktop-mode Safari with touch) and Android apart from desktops', () => {
    expect(homeScreenPlatform(iPhone, 5)).toBe('ios');
    expect(homeScreenPlatform(iPadDesktop, 5)).toBe('ios');
    expect(homeScreenPlatform(iPadDesktop, 0)).toBeNull(); // a real Mac
    expect(homeScreenPlatform(android, 5)).toBe('android');
    expect(homeScreenPlatform(windows, 0)).toBeNull();
  });
});

describe('describeDevice', () => {
  const iPhone =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
  const iPhoneChrome =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0 Mobile/15E148 Safari/604.1';
  const iPadDesktop =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15';
  const android =
    'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';

  it('names Safari and the Home Screen app differently (they are separate entries)', () => {
    expect(describeDevice(iPhone, 5, false)).toBe('iPhone (Safari)');
    expect(describeDevice(iPhone, 5, true)).toBe('iPhone (Home Screen)');
  });

  it('names the browser, the iPad and Android', () => {
    expect(describeDevice(iPhoneChrome, 5, false)).toBe('iPhone (Chrome)');
    expect(describeDevice(iPadDesktop, 5, false)).toBe('iPad (Safari)');
    expect(describeDevice(android, 5, false)).toBe('Android (Chrome)');
    expect(describeDevice('Mozilla/5.0 (Windows NT 10.0)', 0, false)).toBe('Mobile Browser');
  });
});
