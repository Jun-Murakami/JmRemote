// MixCompare in Demo Mode: what a MixCompare instance would send (snapshot, display texts,
// meters, playlist state) without a hub or a plugin. See src/core/demo/types.ts.

import type { DemoInstance } from '../../core';
import type {
  InstanceSnapshot,
  MixCompareState,
  MixCompareTrack,
  PublicInstanceInfo,
} from '../../protocol/types';

export const DEMO_INSTANCE_ID = 'demo-mixcompare-1';
export const DEMO_SHORT_ID = 1;

export const DEMO_INFO: PublicInstanceInfo = {
  instanceId: DEMO_INSTANCE_ID,
  instanceShortId: DEMO_SHORT_ID,
  pluginType: 'mixcompare',
  pluginName: 'MixCompare',
  trackName: 'Master',
  trackColor: '#3e63dd',
  nickname: '',
  format: 'Demo',
  schemaHash: 'demo-mc-v1',
};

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
    const hz = 80 * (20000 / 80) ** norm;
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

/** Levels for `meterLayout.levelFields`: host L/R, playlist L/R peaks (0..1) and LUFS-M. */
export function demoLevels(tSec: number, isPlaying: boolean): number[] {
  const pulse = isPlaying ? 0.55 + 0.35 * Math.abs(Math.sin(tSec * 3.1)) : 0.04;
  const hostL = Math.min(0.98, pulse * (0.9 + 0.1 * Math.sin(tSec * 7.3)));
  const hostR = Math.min(0.98, pulse * (0.88 + 0.12 * Math.cos(tSec * 6.7)));
  const wavL = Math.min(0.98, pulse * (0.94 + 0.06 * Math.sin(tSec * 5.2)));
  const wavR = Math.min(0.98, pulse * (0.92 + 0.08 * Math.cos(tSec * 4.9)));
  const lufs = isPlaying ? -14.0 + Math.sin(tSec * 1.5) * 2.5 : -60.0;
  return [hostL, hostR, wavL, wavR, lufs];
}

/** Transport advance per ~33 ms demo tick: one pass over a 214 s track. */
const SEEK_STEP = 1 / (30 * 214);

export const mixCompareDemo: DemoInstance = {
  info: DEMO_INFO,
  createSnapshot: createDemoSnapshot,
  formatDisplayText: formatDemoDisplayText,
  tick: ({ tSec, params, isGesturing }) => {
    const playing = (params.TRANSPORT_PLAYING?.value ?? 0) >= 0.5;
    const seek = params.TRANSPORT_SEEK_NORM;
    const advance = playing && seek !== undefined && !isGesturing(seek.id);
    return {
      levels: demoLevels(tSec, playing),
      paramChanges: advance ? [{ id: seek.id, value: (seek.value + SEEK_STEP) % 1 }] : [],
    };
  },
  invokeCommand: (request) =>
    request.command === 'mixcompare.selectTrack' ? { activeTrackId: request.args.trackId } : null,
};
