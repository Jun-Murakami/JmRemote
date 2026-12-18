// Protocol v1 types & binary decoder (safe in non-Secure Context http://)

export const PROTOCOL_VERSION = 1;
export const BINARY_MAGIC_0 = 0x4a; // 'J'
export const BINARY_MAGIC_1 = 0x4d; // 'M'
export const BINARY_HEADER_BYTES = 16;
export const MAX_BINARY_PAYLOAD_BYTES = 4096;

let cmdCounter = 0;
/** Non-Secure-Context safe command ID generator (never uses crypto.randomUUID). */
export function nextCommandId(): string {
  cmdCounter += 1;
  return `cmd-${cmdCounter}`;
}

export interface Envelope<T = unknown> {
  v: number;
  type: string;
  id?: string;
  ts?: number;
  payload: T;
}

export interface ParamDescriptor {
  id: string;
  name: string;
  kind: 'float' | 'bool' | 'enum' | string;
  minReal?: number;
  maxReal?: number;
  defaultNorm: number;
  value: number;
  unit?: string;
  labels?: string[];
  displayText: string;
}

export interface MeterLayout {
  levelFields: string[];
  spectrumBins: number;
}

export interface PublicInstanceInfo {
  instanceId: string;
  instanceShortId: number;
  pluginType: string;
  pluginName: string;
  trackName: string;
  nickname: string;
  format: string;
  schemaHash: string;
}

export interface PlaylistItem {
  id: string;
  title: string;
  durationSec: number;
}

export interface InstanceSnapshot {
  instanceId: string;
  instanceShortId: number;
  schemaHash: string;
  compact?: boolean;
  meterLayout: MeterLayout;
  params: ParamDescriptor[];
  state: Record<string, unknown>;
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

export interface ParsedPairFragment {
  pairToken: string;
  hubId?: string;
}

/**
 * Parses #v=1&pair=<token>&hub=<hubId> and clears URL fragment via history.replaceState.
 */
export function consumePairFragment(hash: string): ParsedPairFragment | null {
  const trimmed = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!trimmed) return null;
  const params = new URLSearchParams(trimmed);
  const pairToken = params.get('pair');
  if (!pairToken) return null;
  const hubId = params.get('hub') ?? undefined;
  return { pairToken, hubId };
}
