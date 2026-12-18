// Protocol v1 for the web client.
//
// Every message / payload shape comes from ./generated/messages.ts, which is generated from
// protocol/schema/messages.schema.json (the single source of truth, ADR-06; regenerate with
// `bun run gen:protocol`). This module re-exports those types and adds the hand-written runtime
// helpers: binary meter decoder (and the level-frame encoder Demo Mode uses), command IDs,
// sequence comparison, pairing fragment parsing.
// Everything here must stay safe in a non-Secure Context (http://, no crypto.randomUUID).

import type {
  CommandInvokePayload,
  HubToClientMessage,
  InstanceSnapshotPayload,
  ParamDescriptor,
  ParamValue,
  ProtocolVersion,
} from './generated/messages';

export type * from './generated/messages';

export const PROTOCOL_VERSION: ProtocolVersion = 1;
export const BINARY_MAGIC_0 = 0x4a; // 'J'
export const BINARY_MAGIC_1 = 0x4d; // 'M'
export const BINARY_HEADER_BYTES = 16;
export const MAX_BINARY_PAYLOAD_BYTES = 4096;

/** The `instance.snapshot` payload as kept in the store. */
export type InstanceSnapshot = InstanceSnapshotPayload;

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/**
 * A `command.invoke` payload without `instanceId` (the store fills in the target instance).
 * Still a discriminated union on `command`, so each command's `args` are checked at compile time.
 */
export type CommandRequest = DistributiveOmit<CommandInvokePayload, 'instanceId'>;

let cmdCounter = 0;
/** Non-Secure-Context safe command ID generator (never uses crypto.randomUUID). */
export function nextCommandId(): string {
  cmdCounter += 1;
  return `cmd-${cmdCounter}`;
}

/**
 * Parses one text frame received on /client.
 *
 * Returns null for non-JSON text and for values that are not an envelope (an object with a string
 * `type` and an object `payload`). This is NOT schema validation: the hub validates what it
 * forwards, and per the compatibility rules (docs/02-protocol.md §7) the receiver must tolerate
 * unknown fields and unknown `type`s, so the caller's `switch (msg.type)` needs a default branch
 * that ignores anything it does not know.
 */
export function parseHubToClientMessage(text: string): HubToClientMessage | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isPlainObject(data)) return null;
  if (typeof data.type !== 'string' || !isPlainObject(data.payload)) return null;
  return data as unknown as HubToClientMessage;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * `instance.snapshot` params are full descriptors, or bare values when `compact` is true (the
 * client already holds the definitions for that schemaHash).
 */
export function isParamDescriptor(p: ParamDescriptor | ParamValue): p is ParamDescriptor {
  return 'kind' in p && 'name' in p && 'defaultNorm' in p;
}

export interface DecodedMeterFrame {
  frameType: number;
  instanceShortId: number;
  seq: number;
  levels?: Float32Array;
  spectrum?: Uint8Array;
}

/**
 * Signed 32-bit sequence comparison supporting wrap-around.
 */
export function isNewerSeq(seq: number, lastSeq: number | null): boolean {
  if (lastSeq === null) return true;
  return ((seq - lastSeq) | 0) > 0;
}

/**
 * Builds a FrameType 1 (Level) frame: the inverse of decodeBinaryMeterFrame for levels. The phone
 * never sends binary frames; this is for Demo Mode (which feeds its meters through the same
 * decoder as real hub frames) and for tests.
 */
export function encodeLevelMeterFrame(
  instanceShortId: number,
  seq: number,
  levels: readonly number[],
): ArrayBuffer {
  const payloadBytes = levels.length * 4;
  const buf = new ArrayBuffer(BINARY_HEADER_BYTES + payloadBytes);
  const view = new DataView(buf);
  view.setUint8(0, BINARY_MAGIC_0);
  view.setUint8(1, BINARY_MAGIC_1);
  view.setUint8(2, PROTOCOL_VERSION);
  view.setUint8(3, 1);
  view.setUint32(4, instanceShortId, true);
  view.setUint32(8, seq, true);
  view.setUint32(12, payloadBytes, true);
  levels.forEach((level, i) => {
    view.setFloat32(BINARY_HEADER_BYTES + i * 4, level, true);
  });
  return buf;
}

/** Builds a FrameType 2 (Spectrum256) frame, for Demo Mode and tests (see encodeLevelMeterFrame). */
export function encodeSpectrumFrame(
  instanceShortId: number,
  seq: number,
  bins: Uint8Array,
): ArrayBuffer {
  const buf = new ArrayBuffer(BINARY_HEADER_BYTES + bins.length);
  const view = new DataView(buf);
  view.setUint8(0, BINARY_MAGIC_0);
  view.setUint8(1, BINARY_MAGIC_1);
  view.setUint8(2, PROTOCOL_VERSION);
  view.setUint8(3, 2);
  view.setUint32(4, instanceShortId, true);
  view.setUint32(8, seq, true);
  view.setUint32(12, bins.length, true);
  new Uint8Array(buf, BINARY_HEADER_BYTES).set(bins);
  return buf;
}

/** A Spectrum256 byte back to dB (0..255 = -100..0 dB, linear; docs/02 §5). */
export function spectrumByteToDb(byte: number): number {
  return (byte / 255) * 100 - 100;
}

/** dB to a Spectrum256 byte (clamped), the plugin's quantisation (for Demo Mode). */
export function spectrumDbToByte(db: number): number {
  if (!(db > -100)) return 0;
  if (db >= 0) return 255;
  return Math.round(((db + 100) * 255) / 100);
}

export function decodeBinaryMeterFrame(buf: ArrayBuffer): DecodedMeterFrame | null {
  if (buf.byteLength < BINARY_HEADER_BYTES) return null;
  const view = new DataView(buf);
  if (view.getUint8(0) !== BINARY_MAGIC_0 || view.getUint8(1) !== BINARY_MAGIC_1) {
    return null;
  }
  const version = view.getUint8(2);
  if (version !== PROTOCOL_VERSION) return null;
  const frameType = view.getUint8(3);
  const instanceShortId = view.getUint32(4, true);
  const seq = view.getUint32(8, true);
  const payloadBytes = view.getUint32(12, true);
  if (payloadBytes > MAX_BINARY_PAYLOAD_BYTES) return null;
  if (buf.byteLength !== BINARY_HEADER_BYTES + payloadBytes) return null;

  if (frameType === 1) {
    if (payloadBytes % 4 !== 0) return null;
    const count = payloadBytes / 4;
    const levels = new Float32Array(count);
    for (let i = 0; i < count; i += 1) {
      levels[i] = view.getFloat32(BINARY_HEADER_BYTES + i * 4, true);
    }
    return { frameType, instanceShortId, seq, levels };
  }
  if (frameType === 2) {
    const spectrum = new Uint8Array(buf, BINARY_HEADER_BYTES, payloadBytes);
    return { frameType, instanceShortId, seq, spectrum };
  }
  return null;
}

/** `pairToken` in the QR fragment: a 256-bit token in lowercase hex (`Token256` in the schema). */
const PAIR_TOKEN_PATTERN = /^[0-9a-f]{64}$/;

export type ParsedPairFragment =
  | { kind: 'pair'; pairToken: string; hubId?: string }
  /** The fragment has a `pair` parameter, but it is not a 256-bit hex token. */
  | { kind: 'malformed' };

/**
 * Parses the QR fragment `#v=1&pair=<token>&hub=<hubId>`. Returns null when there is no `pair`
 * parameter. The caller scrubs the fragment from the URL (history.replaceState) for any non-null
 * result, malformed included, and never sends a malformed token to the hub.
 */
export function consumePairFragment(hash: string): ParsedPairFragment | null {
  const trimmed = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!trimmed) return null;
  const params = new URLSearchParams(trimmed);
  const pairToken = params.get('pair');
  if (pairToken === null) return null;
  if (!PAIR_TOKEN_PATTERN.test(pairToken)) return { kind: 'malformed' };
  const hubId = params.get('hub') ?? undefined;
  return { kind: 'pair', pairToken, hubId };
}
