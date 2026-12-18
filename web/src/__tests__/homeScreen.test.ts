// The Home Screen assets: the manifest and index.html point at icons that exist, at the sizes
// they claim (the icons come from the Zero series installer icon, cmake/icon.png).

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WEB_ROOT } from '../../scripts/protocolTypegen';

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
});
