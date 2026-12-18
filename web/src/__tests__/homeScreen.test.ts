// The Home Screen assets: the manifest and index.html point at icons that exist, at the sizes
// they claim (the icons come from the Zero series installer icon, cmake/icon.png).

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WEB_ROOT } from '../../scripts/protocolTypegen';
import { zeroColors } from '../design/tokens';

const PUBLIC = resolve(WEB_ROOT, 'public');

function pngSize(path: string): [number, number] {
  const b = readFileSync(path);
  expect(b.subarray(1, 4).toString('ascii')).toBe('PNG');
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

interface ManifestIcon {
  src: string;
  sizes: string;
  purpose: string;
}

describe('Home Screen assets', () => {
  it('the manifest icons exist at their sizes, with a maskable set', () => {
    const manifest = JSON.parse(readFileSync(join(PUBLIC, 'manifest.webmanifest'), 'utf8')) as {
      display: string;
      icons: ManifestIcon[];
    };
    expect(manifest.display).toBe('standalone');
    for (const icon of manifest.icons) {
      const [w, h] = icon.sizes.split('x').map(Number);
      expect(pngSize(join(PUBLIC, icon.src))).toEqual([w, h]);
    }
    expect(manifest.icons.some((i) => i.purpose === 'maskable')).toBe(true);
  });

  it('index.html links the manifest and a 180 px touch icon', () => {
    const html = readFileSync(resolve(WEB_ROOT, 'index.html'), 'utf8');
    const href = (rel: string) => html.match(new RegExp(`rel="${rel}"[^>]*href="([^"]+)"`))?.[1];
    expect(href('manifest')).toBe('/manifest.webmanifest');
    const touch = href('apple-touch-icon');
    expect(touch).toBeDefined();
    expect(existsSync(join(PUBLIC, touch ?? ''))).toBe(true);
    expect(pngSize(join(PUBLIC, touch ?? ''))).toEqual([180, 180]);
  });

  it('keeps iOS 26+ from blurring the top: no translucent status bar, a fixed opaque strip', () => {
    const html = readFileSync(resolve(WEB_ROOT, 'index.html'), 'utf8');
    // black-translucent keeps the Liquid Glass blur over the top of a Home Screen app.
    expect(html).not.toMatch(/name="apple-mobile-web-app-status-bar-style"/);
    // WebKit takes the fill colour from a fixed, full-width, opaque box over 10 px tall at the
    // top edge; it must be in the HTML (first paint) and match the window colour (invisible).
    expect(html).toMatch(/<body>\s*<div class="status-bar-fill"/);
    const rule = html.match(/\.status-bar-fill\s*\{([^}]*)\}/)?.[1] ?? '';
    const decl = (name: string) => rule.match(new RegExp(`${name}:\\s*([^;]+);`))?.[1].trim();
    expect(decl('position')).toBe('fixed');
    expect(decl('top')).toBe('0');
    expect(decl('left')).toBe('0');
    expect(decl('right')).toBe('0');
    expect(Number.parseFloat(decl('height') ?? '0')).toBeGreaterThan(10);
    expect(decl('background-color')?.toLowerCase()).toBe(zeroColors.windowBackground.toLowerCase());
    expect(decl('pointer-events')).toBe('none');
  });
});
