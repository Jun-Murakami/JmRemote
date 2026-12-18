// @vitest-environment jsdom
//
// The phone's half of remembered devices against the shared vectors in
// protocol/fixtures/crypto (the hub checks the same files), plus its localStorage handling.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as ed from '@noble/ed25519';
import { hexToBytes } from '@noble/hashes/utils.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { FIXTURES_ROOT } from '../../protocol/__tests__/protocolFixtures';
import {
  authMessage,
  clearStoredDevice,
  createDeviceKeyPair,
  loadStoredDevice,
  pairCommitmentOf,
  pairingCode,
  publicKeyOf,
  saveStoredDevice,
  signChallenge,
} from '../deviceAuth';

interface PairingCase {
  hubNonce: string;
  devicePublicKey: string;
  pairCommitment: string;
  approvalCode: string;
}
interface AuthCase {
  secretKey: string;
  publicKey: string;
  hubId: string;
  deviceId: string;
  challenge: string;
  message: string;
  signature: string;
}

function vectors<T>(name: string): T[] {
  return JSON.parse(readFileSync(join(FIXTURES_ROOT, 'crypto', name), 'utf8')).cases as T[];
}

describe('pairing code', () => {
  it('matches the shared vectors', () => {
    for (const c of vectors<PairingCase>('pairing-code.json')) {
      expect(pairCommitmentOf(c.hubNonce)).toBe(c.pairCommitment);
      expect(pairingCode(c.hubNonce, c.devicePublicKey)).toBe(c.approvalCode);
    }
  });

  it('changes when the key changes (what a swapped key would show)', () => {
    const [c] = vectors<PairingCase>('pairing-code.json');
    const other = createDeviceKeyPair().publicKey;
    expect(pairingCode(c.hubNonce, other)).not.toBe(c.approvalCode);
  });
});

describe('reconnect signature', () => {
  it('matches the shared vectors (Ed25519 is deterministic)', () => {
    for (const c of vectors<AuthCase>('device-auth.json')) {
      expect(publicKeyOf(c.secretKey)).toBe(c.publicKey);
      const message = authMessage(c.hubId, c.deviceId, c.challenge);
      expect(Buffer.from(message).toString('hex')).toBe(c.message);
      expect(signChallenge(c.secretKey, c.hubId, c.deviceId, c.challenge)).toBe(c.signature);
    }
  });

  it('a fresh key pair signs and verifies', () => {
    const keys = createDeviceKeyPair();
    const challenge = 'ab'.repeat(32);
    const deviceId = `dev-${'0'.repeat(32)}`;
    const sig = signChallenge(keys.secretKey, 'hub', deviceId, challenge);
    const msg = authMessage('hub', deviceId, challenge);
    expect(ed.verify(hexToBytes(sig), msg, hexToBytes(keys.publicKey))).toBe(true);
  });
});

describe('stored device', () => {
  beforeEach(() => window.localStorage.clear());

  it('saves, loads and clears', () => {
    const device = { hubId: 'hub-1', deviceId: `dev-${'1'.repeat(32)}`, secretKey: 'a'.repeat(64) };
    saveStoredDevice(device);
    expect(loadStoredDevice()).toEqual(device);
    clearStoredDevice();
    expect(loadStoredDevice()).toBeNull();
  });

  it('ignores damaged entries', () => {
    window.localStorage.setItem('jmremote.device.v1', '{not json');
    expect(loadStoredDevice()).toBeNull();
    window.localStorage.setItem(
      'jmremote.device.v1',
      JSON.stringify({ hubId: 'h', deviceId: 'nope', secretKey: 'a'.repeat(64) }),
    );
    expect(loadStoredDevice()).toBeNull();
  });
});
