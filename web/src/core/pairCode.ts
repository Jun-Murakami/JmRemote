// The pairing code the hub window shows under the QR code (docs/02 §4.1): for a JmRemote page
// added to the Home Screen, which cannot scan the QR code (the camera needs https, and a QR
// scanned with the Camera app opens Safari, whose storage the Home Screen app does not share).

/** Crockford base32: no I, L, O or U. Same alphabet as the hub. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const PAIR_CODE_LENGTH = 8;

/**
 * What the user typed → the code the hub expects (`4F7K9QX2`), or null. Case, spaces and the
 * hyphen are ignored, and O / I / L are read as 0 / 1 / 1 as Crockford base32 does.
 */
export function normalizePairCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (code.length !== PAIR_CODE_LENGTH) return null;
  for (const c of code) {
    if (!ALPHABET.includes(c)) return null;
  }
  return code;
}

/** Whether the page runs as a Home Screen / installed web app rather than in a browser tab. */
export function isStandaloneApp(): boolean {
  if (typeof window === 'undefined') return false;
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return iosStandalone || window.matchMedia?.('(display-mode: standalone)').matches === true;
}
