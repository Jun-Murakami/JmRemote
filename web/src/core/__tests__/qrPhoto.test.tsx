// @vitest-environment jsdom
//
// Pairing from a photo of the QR code (Home Screen app only): what a code means on this page, the
// search at several sizes, and the button. jsdom has no canvas, so the "photo" is drawn here.

import { ThemeProvider } from '@mui/material/styles';
import encodeQR from 'qr';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { zeroTheme } from '../../design';
import { parsePairQr, readQrPhoto } from '../qrPhoto';
import { useRemoteStore } from '../store/remoteStore';
import { PairingView } from '../views/PairingView';

const TOKEN = 'a3f09b12'.repeat(8);
const HUB = '3f2b8c1e-5d7a-4e21-9c0b-6a1f2e3d4c5b';
const pairUrl = (host: string) => `http://${host}/#v=1&pair=${TOKEN}&hub=${HUB}`;

/** What the photo shows, and the longest side from which the code can be made out. */
let photo: { text: string | null; readableAt: number };
let sizes: number[];
let closed: number;

function drawPhoto(width: number, height: number): ImageData {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  if (photo.text !== null && Math.max(width, height) <= photo.readableAt) {
    const modules = encodeQR(photo.text, 'raw', { ecc: 'medium', border: 4 });
    const side = Math.min(width, height);
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < side; x++) {
        const dark =
          modules[Math.floor((y * modules.length) / side)][Math.floor((x * modules.length) / side)];
        if (dark) data.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3);
      }
    }
  }
  return { width, height, data, colorSpace: 'srgb' } as ImageData;
}

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  photo = { text: null, readableAt: Number.POSITIVE_INFINITY };
  sizes = [];
  closed = 0;
  vi.stubGlobal('createImageBitmap', async () => ({
    width: 3024,
    height: 4032,
    close: () => {
      closed += 1;
    },
  }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => ({
    drawImage: () => {},
    getImageData: (_x: number, _y: number, w: number, h: number) => {
      sizes.push(Math.max(w, h));
      return drawPhoto(w, h);
    },
  })) as unknown as HTMLCanvasElement['getContext']);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('parsePairQr', () => {
  it("takes the token of this page's hub", () => {
    expect(parsePairQr(pairUrl('192.168.1.20:8765'), '192.168.1.20:8765')).toEqual({
      kind: 'pair',
      pairToken: TOKEN,
      hubId: HUB,
    });
  });

  it('does not use a token for another address or port', () => {
    expect(parsePairQr(pairUrl('192.168.1.21:8765'), '192.168.1.20:8765').kind).toBe(
      'otherAddress',
    );
    expect(parsePairQr(pairUrl('192.168.1.20:8766'), '192.168.1.20:8765').kind).toBe(
      'otherAddress',
    );
  });

  it('recognizes other QR codes', () => {
    for (const text of [
      'hello',
      'https://example.com/',
      'http://192.168.1.20:8765/',
      'http://192.168.1.20:8765/#v=1&pair=short',
    ]) {
      expect(parsePairQr(text, '192.168.1.20:8765').kind).toBe('notPairing');
    }
  });
});

describe('readQrPhoto', () => {
  it('stops at the first size with a readable code', async () => {
    photo.text = pairUrl('192.168.1.20:8765');
    expect(await readQrPhoto(new Blob())).toBe(photo.text);
    expect(sizes).toEqual([1600]);
    expect(closed).toBe(1);
  });

  it('tries the other sizes, and gives up without a code', async () => {
    photo = { text: pairUrl('192.168.1.20:8765'), readableAt: 1000 };
    expect(await readQrPhoto(new Blob())).toBe(photo.text);
    expect(sizes).toEqual([1600, 1000]);

    sizes = [];
    photo.text = null;
    expect(await readQrPhoto(new Blob())).toBeNull();
    expect(sizes).toEqual([1600, 1000, 2800, 700]);
    expect(closed).toBe(2);
  });
});

describe('Take a photo of the QR code', () => {
  let container: HTMLDivElement;
  let root: Root;
  const connect = vi.fn();
  const original = useRemoteStore.getState().connectWithPairToken;

  const show = (standalone: boolean) => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: standalone && query.includes('standalone'),
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    act(() =>
      useRemoteStore.setState({
        phase: 'idle',
        errorMessage: null,
        connectWithPairToken: connect,
      }),
    );
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    act(() =>
      root.render(
        <ThemeProvider theme={zeroTheme}>
          <PairingView demoInstances={[]} />
        </ThemeProvider>,
      ),
    );
    return container.querySelector<HTMLInputElement>('input[type="file"]');
  };

  const takePhoto = async (input: HTMLInputElement) => {
    Object.defineProperty(input, 'files', { configurable: true, value: [new Blob()] });
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }));
      // The photo is read in promise callbacks, all of them done by the next task.
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    connect.mockReset();
    act(() => useRemoteStore.setState({ connectWithPairToken: original }));
  });

  it('is only there in the Home Screen app', () => {
    expect(show(false)).toBeNull();
    expect(container.textContent).not.toContain('Take a photo');
    expect(container.textContent).not.toContain('shutter button');
    expect(container.textContent).not.toContain('- OR -');
    expect(container.textContent).toContain("with your phone's camera");
    act(() => root.unmount());
    container.remove();

    const input = show(true);
    expect(input?.getAttribute('capture')).toBe('environment');
    expect(input?.accept).toBe('image/*');
    const button = input?.closest('label') as Element;
    expect(button.textContent).toBe('Take a photo of the QR code');
    // Right under the button, in orange: the camera will not do it by itself.
    const hint = button.nextElementSibling as Element;
    expect(hint.textContent).toContain('Press the shutter button to take a photo.');
    expect(getComputedStyle(hint).color).toBe('rgb(255, 171, 0)');
    // Then the other way in: the code typed by hand.
    expect(container.textContent).toMatch(/to take a photo\.- OR -Pairing code/);
  });

  it('pairs with the code in the photo', async () => {
    const input = show(true) as HTMLInputElement;
    photo.text = pairUrl(window.location.host);
    await takePhoto(input);
    expect(connect).toHaveBeenCalledWith(TOKEN, HUB);
  });

  it('says why a photo did not work, and connects nowhere', async () => {
    const input = show(true) as HTMLInputElement;
    await takePhoto(input);
    expect(container.textContent).toContain("Couldn't find a QR code");

    photo.text = 'https://example.com/';
    await takePhoto(input);
    expect(container.textContent).toContain('not the QR code of JmRemote');

    photo.text = pairUrl('192.168.1.99:8765');
    await takePhoto(input);
    expect(container.textContent).toContain('another address');
    expect(connect).not.toHaveBeenCalled();
  });
});
