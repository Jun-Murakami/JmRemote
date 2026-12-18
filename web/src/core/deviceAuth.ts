// Remembered devices (docs/02 §4.1, docs/03): the phone's Ed25519 key, the pairing code derived
// from the hub's committed nonce, and the signature that reconnects without the QR code.
//
// The page is plain http on the LAN, so WebCrypto (crypto.subtle) does not exist: Ed25519 and
// SHA-2 come from @noble (synchronous, pure JS). Randomness is crypto.getRandomValues, which
// http pages have. No secret ever goes on the wire: pairing sends the public key, reconnecting
// sends a signature over a fresh hub challenge.

import * as ed from '@noble/ed25519';
import { sha256, sha512 } from '@noble/hashes/sha2.js';
import { bytesToHex, concatBytes, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';

ed.hashes.sha512 = sha512;

/** Domain of the pairing code hash (docs/02 §4.1). */
export const PAIR_CODE_DOMAIN = 'jmremote-pair-v1';
/** Domain of the signed reconnect message (docs/02 §4.1). */
export const AUTH_SIGNATURE_DOMAIN = 'jmremote-auth-v1';

const HEX32 = /^[0-9a-f]{64}$/;
const DEVICE_ID = /^dev-[0-9a-f]{32}$/;
const HUB_ID_MAX = 64;

export interface DeviceKeyPair {
  /** 32-byte Ed25519 seed, hex. Stays on the phone. */
  secretKey: string;
  /** 32-byte public key, hex. Sent when pairing. */
  publicKey: string;
}

export function createDeviceKeyPair(): DeviceKeyPair {
  const { secretKey, publicKey } = ed.keygen();
  return { secretKey: bytesToHex(secretKey), publicKey: bytesToHex(publicKey) };
}

export function publicKeyOf(secretKeyHex: string): string {
  return bytesToHex(ed.getPublicKey(hexToBytes(secretKeyHex)));
}

/** SHA-256 of the hub nonce: what `auth.challenge.pairCommitment` must be. */
export function pairCommitmentOf(hubNonceHex: string): string {
  return bytesToHex(sha256(hexToBytes(hubNonceHex)));
}

/**
 * The 6-digit code both screens show while pairing: SHA-256(domain ‖ hubNonce ‖ devicePublicKey),
 * first 4 bytes big-endian mod 1,000,000, as "ddd-ddd". The hub committed to its nonce before it
 * saw the key, so a key swapped in on the way gives a different code.
 */
export function pairingCode(hubNonceHex: string, devicePublicKeyHex: string): string {
  const digest = sha256(
    concatBytes(
      utf8ToBytes(PAIR_CODE_DOMAIN),
      hexToBytes(hubNonceHex),
      hexToBytes(devicePublicKeyHex),
    ),
  );
  const n = ((digest[0] << 24) | (digest[1] << 16) | (digest[2] << 8) | digest[3]) >>> 0;
  const code = n % 1_000_000;
  const digits = code.toString().padStart(6, '0');
  return `${digits.slice(0, 3)}-${digits.slice(3)}`;
}

/** domain ‖ 0 ‖ hubId ‖ 0 ‖ deviceId ‖ 0 ‖ challenge(32 bytes): what a reconnect signs. */
export function authMessage(hubId: string, deviceId: string, challengeHex: string): Uint8Array {
  const zero = new Uint8Array([0]);
  return concatBytes(
    utf8ToBytes(AUTH_SIGNATURE_DOMAIN),
    zero,
    utf8ToBytes(hubId),
    zero,
    utf8ToBytes(deviceId),
    zero,
    hexToBytes(challengeHex),
  );
}

export function signChallenge(
  secretKeyHex: string,
  hubId: string,
  deviceId: string,
  challengeHex: string,
): string {
  return bytesToHex(ed.sign(authMessage(hubId, deviceId, challengeHex), hexToBytes(secretKeyHex)));
}

// ---------------------------------------------------------------------------------------------
// Storage: one remembered hub per page origin (http://<pc>:<port>).
// ---------------------------------------------------------------------------------------------

const STORAGE_KEY = 'jmremote.device.v1';

export interface StoredDevice {
  hubId: string;
  deviceId: string;
  secretKey: string;
}

function isStoredDevice(v: unknown): v is StoredDevice {
  if (typeof v !== 'object' || v === null) return false;
  const d = v as Record<string, unknown>;
  return (
    typeof d.hubId === 'string' &&
    d.hubId.length > 0 &&
    d.hubId.length <= HUB_ID_MAX &&
    typeof d.deviceId === 'string' &&
    DEVICE_ID.test(d.deviceId) &&
    typeof d.secretKey === 'string' &&
    HEX32.test(d.secretKey)
  );
}

/** The remembered device for this origin, or null (none, unreadable, or storage blocked). */
export function loadStoredDevice(): StoredDevice | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isStoredDevice(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function saveStoredDevice(device: StoredDevice): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(device));
  } catch {
    // Private browsing or storage full: the device simply is not remembered on this phone.
  }
}

export function clearStoredDevice(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing stored.
  }
}

export function isHex32(s: string | undefined): s is string {
  return typeof s === 'string' && HEX32.test(s);
}
