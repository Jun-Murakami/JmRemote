// Pairing from a photo of the hub's QR code, for the Home Screen app: a QR code scanned with the
// Camera app opens Safari, whose storage the Home Screen app does not share. A live camera picture
// needs https (docs/05 §1), but a file input opens the camera over plain http too. The photo is
// read here and goes nowhere.

import decodeQR from 'qr/decode.js';
import { consumePairFragment } from '../protocol/types';

/**
 * Longest side in px at which the photo is searched, in this order. Smaller copies average out
 * noise and the pixel pattern of a photographed screen; the large one is for a code that takes up
 * little of the photo.
 */
const SEARCH_SIZES = [1600, 1000, 2800, 700];
/** Time for the decoder's extra attempts per size (its own default is one frame of video). */
const SEARCH_MS = 300;

/** The text of the QR code in the photo, or null without a readable one. */
export async function readQrPhoto(photo: Blob): Promise<string | null> {
  // Not an <img> with a blob: address: the hub's Content-Security-Policy does not allow those.
  const bitmap = await createImageBitmap(photo);
  try {
    const longest = Math.max(bitmap.width, bitmap.height);
    const sizes = new Set(SEARCH_SIZES.map((size) => Math.min(size, longest)));
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    for (const size of sizes) {
      canvas.width = Math.max(1, Math.round((bitmap.width * size) / longest));
      canvas.height = Math.max(1, Math.round((bitmap.height * size) / longest));
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      try {
        return decodeQR(ctx.getImageData(0, 0, canvas.width, canvas.height), {
          timeLimit: SEARCH_MS,
        });
      } catch {
        // No readable code at this size.
      }
    }
    return null;
  } finally {
    bitmap.close();
  }
}

export type PairQr =
  | { kind: 'pair'; pairToken: string; hubId?: string }
  /** The code of a hub at another address than this page's. */
  | { kind: 'otherAddress' }
  /** Some other QR code. */
  | { kind: 'notPairing' };

/**
 * What a scanned code means on the page served from `pageHost` (`192.168.1.20:8765`). The page can
 * only reach the hub it came from, so a token for another address is not sent anywhere.
 */
export function parsePairQr(text: string, pageHost: string): PairQr {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { kind: 'notPairing' };
  }
  const parsed = consumePairFragment(url.hash);
  if (parsed?.kind !== 'pair') return { kind: 'notPairing' };
  if (url.host !== pageHost) return { kind: 'otherAddress' };
  return parsed;
}
