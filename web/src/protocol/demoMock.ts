import {
  BINARY_HEADER_BYTES,
  BINARY_MAGIC_0,
  BINARY_MAGIC_1,
  PROTOCOL_VERSION,
  type InstanceSnapshot,
  type MixCompareState,
  type MixCompareTrack,
  type PublicInstanceInfo,
} from './types';

export const DEMO_INSTANCE_ID = 'demo-mixcompare-1';
export const DEMO_SHORT_ID = 1;

export const DEMO_INSTANCES: PublicInstanceInfo[] = [
  {
    instanceId: DEMO_INSTANCE_ID,
    instanceShortId: DEMO_SHORT_ID,
    pluginType: 'mixcompare',
    pluginName: 'MixCompare',
    trackName: 'Master',
    nickname: 'Demo Master Ref',
    format: 'Demo',
    schemaHash: 'demo-mc-v1',
  },
];

export const DEMO_PLAYLIST: MixCompareTrack[] = [
  { id: 'trk_01', title: 'Reference_Pop_Master.wav', durationSec: 214.0 },
  { id: 'trk_02', title: 'Reference_Acoustic_24bit.wav', durationSec: 188.5 },
  { id: 'trk_03', title: 'Client_RoughMix_v2.wav', durationSec: 201.0 },
];

export function createDemoSnapshot(): InstanceSnapshot {
  const state: MixCompareState = {
    activeTrackId: 'trk_01',
    playlist: DEMO_PLAYLIST,
    durationSec: 214.0,
  };
  return {
    instanceId: DEMO_INSTANCE_ID,
    instanceShortId: DEMO_SHORT_ID,
    schemaHash: 'demo-mc-v1',
    compact: false,
    meterLayout: {
      levelFields: ['hostPeakL', 'hostPeakR', 'playlistPeakL', 'playlistPeakR', 'lufsM'],
      spectrumBins: 0,
    },
    params: [
      {
        id: 'SOURCE_SELECT',
        name: 'Source',
        kind: 'bool',
        defaultNorm: 0,
        value: 0,
        labels: ['HOST', 'WAV'],
        displayText: 'HOST',
      },
      {
        id: 'HOST_GAIN',
        name: 'Host Gain',
        kind: 'float',
        minReal: -60,
        maxReal: 6,
        defaultNorm: 60 / 66,
        value: 60 / 66,
        unit: 'dB',
        displayText: '0.0 dB',
      },
      {
        id: 'PLAYLIST_GAIN',
        name: 'WAV Gain',
        kind: 'float',
        minReal: -60,
        maxReal: 6,
        defaultNorm: 60 / 66,
        value: 60 / 66,
        unit: 'dB',
        displayText: '0.0 dB',
      },
      {
        id: 'LPF_ENABLED',
        name: 'LPF',
        kind: 'bool',
        defaultNorm: 0,
        value: 0,
        displayText: 'OFF',
      },
      {
        id: 'LPF_FREQ',
        name: 'LPF Freq',
        kind: 'float',
        minReal: 80,
        maxReal: 20000,
        defaultNorm: 0.65,
        value: 0.65,
        unit: 'Hz',
        displayText: '2000 Hz',
      },
      {
        id: 'TRANSPORT_PLAYING',
        name: 'Play',
        kind: 'bool',
        defaultNorm: 0,
        value: 1,
        displayText: 'PLAY',
      },
      {
        id: 'TRANSPORT_LOOP_ENABLED',
        name: 'Loop',
        kind: 'bool',
        defaultNorm: 0,
        value: 1,
        displayText: 'ON',
      },
      {
        id: 'TRANSPORT_SEEK_NORM',
        name: 'Seek',
        kind: 'float',
        minReal: 0,
        maxReal: 1,
        defaultNorm: 0,
        value: 0.22,
        displayText: '0:47',
      },
    ],
    state: { ...state },
  };
}

export function formatDemoDisplayText(paramId: string, norm: number): string {
  if (paramId === 'SOURCE_SELECT') return norm >= 0.5 ? 'WAV' : 'HOST';
  if (paramId === 'HOST_GAIN' || paramId === 'PLAYLIST_GAIN') {
    const db = -60 + norm * 66;
    return `${db >= 0 ? '+' : ''}${db.toFixed(1)} dB`;
  }
  if (paramId === 'LPF_ENABLED') return norm >= 0.5 ? 'ON' : 'OFF';
  if (paramId === 'LPF_FREQ') {
    const hz = 80 * Math.pow(20000 / 80, norm);
    return hz >= 1000 ? `${(hz / 1000).toFixed(2)} kHz` : `${Math.round(hz)} Hz`;
  }
  if (paramId === 'TRANSPORT_PLAYING') return norm >= 0.5 ? 'PLAY' : 'PAUSE';
  if (paramId === 'TRANSPORT_LOOP_ENABLED') return norm >= 0.5 ? 'ON' : 'OFF';
  if (paramId === 'TRANSPORT_SEEK_NORM') {
    const sec = Math.round(norm * 214);
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  }
  return `${Math.round(norm * 100)}%`;
}

/** Builds a valid protocol-v1 Binary Frame (FrameType 1) for Demo Mode testing. */
export function buildDemoMeterFrame(seq: number, tSec: number, isPlaying: boolean): ArrayBuffer {
  const payloadBytes = 5 * 4;
  const buf = new ArrayBuffer(BINARY_HEADER_BYTES + payloadBytes);
  const view = new DataView(buf);
  view.setUint8(0, BINARY_MAGIC_0);
  view.setUint8(1, BINARY_MAGIC_1);
  view.setUint8(2, PROTOCOL_VERSION);
  view.setUint8(3, 1);
  view.setUint32(4, DEMO_SHORT_ID, true);
  view.setUint32(8, seq, true);
  view.setUint32(12, payloadBytes, true);

  const pulse = isPlaying ? 0.55 + 0.35 * Math.abs(Math.sin(tSec * 3.1)) : 0.04;
  const hostL = Math.min(0.98, pulse * (0.9 + 0.1 * Math.sin(tSec * 7.3)));
  const hostR = Math.min(0.98, pulse * (0.88 + 0.12 * Math.cos(tSec * 6.7)));
  const wavL = Math.min(0.98, pulse * (0.94 + 0.06 * Math.sin(tSec * 5.2)));
  const wavR = Math.min(0.98, pulse * (0.92 + 0.08 * Math.cos(tSec * 4.9)));
  const lufs = isPlaying ? -14.0 + Math.sin(tSec * 1.5) * 2.5 : -60.0;

  view.setFloat32(BINARY_HEADER_BYTES + 0, hostL, true);
  view.setFloat32(BINARY_HEADER_BYTES + 4, hostR, true);
  view.setFloat32(BINARY_HEADER_BYTES + 8, wavL, true);
  view.setFloat32(BINARY_HEADER_BYTES + 12, wavR, true);
  view.setFloat32(BINARY_HEADER_BYTES + 16, lufs, true);
  return buf;
}
