// MixCompare in Demo Mode: what a MixCompare instance would send (snapshot, display texts,
// meters, playlist and position state) without a hub or a plugin. Ranges, choices and meter fields
// match the real plugin (PluginProcessor::createParameterLayout, remote/RemoteBinding.cpp).
// See src/core/demo/types.ts.

import { type DemoInstance, demoBypassParam } from '../../core';
import type {
  InstanceSnapshot,
  MixCompareState,
  MixCompareTrack,
  ParamDescriptor,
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
  bypassed: false,
  nickname: '',
  format: 'Demo',
  schemaHash: 'demo-mc-v2',
};

export const DEMO_PLAYLIST: MixCompareTrack[] = [
  { id: 'trk_01', title: 'Reference_Pop_Master.wav', durationSec: 214.0 },
  { id: 'trk_02', title: 'Reference_Acoustic_24bit.wav', durationSec: 188.5 },
  { id: 'trk_03', title: 'Client_RoughMix_v2.wav', durationSec: 201.0 },
];

/** meterLayout.levelFields of the plugin: peaks and RMS as linear gain, loudness in LKFS. */
export const MIXCOMPARE_LEVEL_FIELDS = [
  'hostPeakL',
  'hostPeakR',
  'playlistPeakL',
  'playlistPeakR',
  'hostRmsL',
  'hostRmsR',
  'playlistRmsL',
  'playlistRmsR',
  'hostMomentary',
  'playlistMomentary',
  'hostMomentaryHold',
  'playlistMomentaryHold',
];

const START_POSITION = 47;

// Simulated plugin state (one demo MixCompare at a time).
const sim = {
  positionSec: START_POSITION,
  durationSec: DEMO_PLAYLIST[0].durationSec,
  lastSeekNorm: START_POSITION / DEMO_PLAYLIST[0].durationSec,
  lastTickSec: -1,
  lastSentPosition: -1,
  hostHold: -70,
  playlistHold: -70,
};

function resetSim() {
  sim.positionSec = START_POSITION;
  sim.durationSec = DEMO_PLAYLIST[0].durationSec;
  sim.lastSeekNorm = START_POSITION / DEMO_PLAYLIST[0].durationSec;
  sim.lastTickSec = -1;
  sim.lastSentPosition = -1;
  sim.hostHold = -70;
  sim.playlistHold = -70;
}

const unit = (id: string, name: string, value: number, displayText: string): ParamDescriptor => ({
  id,
  name,
  kind: 'float',
  minReal: 0,
  maxReal: 1,
  defaultNorm: 0,
  value,
  displayText,
});

const toggle = (id: string, name: string, on: boolean): ParamDescriptor => ({
  id,
  name,
  kind: 'bool',
  defaultNorm: 0,
  value: on ? 1 : 0,
  displayText: on ? 'On' : 'Off',
});

export function createDemoSnapshot(): InstanceSnapshot {
  resetSim();
  const state: MixCompareState = {
    activeTrackId: 'trk_01',
    playlist: DEMO_PLAYLIST,
    durationSec: sim.durationSec,
    positionSec: sim.positionSec,
    hostSyncCapable: true,
  };
  const gain = (id: string, name: string): ParamDescriptor => ({
    id,
    name,
    kind: 'float',
    minReal: -120,
    maxReal: 0,
    defaultNorm: 1,
    value: 1,
    unit: 'dB',
    displayText: '0.0 dB',
  });
  return {
    instanceId: DEMO_INSTANCE_ID,
    instanceShortId: DEMO_SHORT_ID,
    schemaHash: 'demo-mc-v2',
    compact: false,
    meterLayout: { levelFields: MIXCOMPARE_LEVEL_FIELDS, spectrumBins: 0 },
    params: [
      {
        id: 'SOURCE_SELECT',
        name: 'Source',
        kind: 'enum',
        defaultNorm: 0,
        value: 0,
        labels: ['Host', 'Playlist'],
        displayText: 'Host',
      },
      gain('HOST_GAIN', 'Host Gain'),
      gain('PLAYLIST_GAIN', 'Playlist Gain'),
      toggle('LPF_ENABLED', 'LPF Enabled', false),
      {
        id: 'LPF_FREQ',
        name: 'LPF Frequency (24dB/oct)',
        kind: 'float',
        minReal: 20,
        maxReal: 20000,
        defaultNorm: 1,
        value: 1,
        unit: 'Hz',
        displayText: '20000.0 Hz',
      },
      {
        id: 'METERING_MODE',
        name: 'Metering Mode',
        kind: 'enum',
        defaultNorm: 0,
        value: 0,
        labels: ['Peak', 'RMS', 'Momentary'],
        displayText: 'Peak',
      },
      toggle('TRANSPORT_PLAYING', 'Transport Playing', true),
      toggle('TRANSPORT_LOOP_ENABLED', 'Loop Enabled', true),
      unit('TRANSPORT_SEEK_NORM', 'Seek', sim.lastSeekNorm, '0.22'),
      unit('LOOP_START_NORM', 'Loop Start', 0.15, '0.15'),
      unit('LOOP_END_NORM', 'Loop End', 0.55, '0.55'),
      toggle('HOST_SYNC_ENABLED', 'Host Sync', false),
      demoBypassParam(),
    ],
    state: { ...state },
  };
}

export function formatDemoDisplayText(paramId: string, norm: number): string {
  if (paramId === 'SOURCE_SELECT') return norm >= 0.5 ? 'Playlist' : 'Host';
  if (paramId === 'HOST_GAIN' || paramId === 'PLAYLIST_GAIN') {
    const db = -120 + norm * 120;
    return db <= -120 ? '-inf dB' : `${db.toFixed(1)} dB`;
  }
  if (paramId === 'LPF_FREQ') return `${(20 + norm * 19980).toFixed(1)} Hz`;
  if (paramId === 'METERING_MODE')
    return ['Peak', 'RMS', 'Momentary'][Math.round(norm * 2)] ?? 'Peak';
  if (paramId.endsWith('_NORM')) return norm.toFixed(2);
  return norm >= 0.5 ? 'On' : 'Off';
}

const dbToGain = (db: number) => 10 ** (db / 20);

/** One level frame for MIXCOMPARE_LEVEL_FIELDS. */
export function demoLevels(tSec: number, isPlaying: boolean): number[] {
  const swing = isPlaying ? Math.abs(Math.sin(tSec * 3.1)) : 0;
  // Peaks around -12..-1 dBFS while playing, silence otherwise.
  const peak = (phase: number, trim: number) =>
    isPlaying ? dbToGain(-12 + 10 * swing * (0.9 + 0.1 * Math.sin(tSec * phase)) + trim) : 0;
  const hostL = peak(7.3, 0);
  const hostR = peak(6.7, -0.6);
  const listL = peak(5.2, -1.2);
  const listR = peak(4.9, -1.6);
  const rms = (g: number) => g * 0.45;
  const hostM = isPlaying ? -14 + Math.sin(tSec * 1.5) * 2.5 : -70;
  const listM = isPlaying ? -16 + Math.sin(tSec * 1.2) * 2 : -70;
  sim.hostHold = Math.max(sim.hostHold, hostM);
  sim.playlistHold = Math.max(sim.playlistHold, listM);
  return [
    hostL,
    hostR,
    listL,
    listR,
    rms(hostL),
    rms(hostR),
    rms(listL),
    rms(listR),
    hostM,
    listM,
    sim.hostHold,
    sim.playlistHold,
  ];
}

export const mixCompareDemo: DemoInstance = {
  info: DEMO_INFO,
  createSnapshot: createDemoSnapshot,
  formatDisplayText: formatDemoDisplayText,
  tick: ({ tSec, params }) => {
    const value = (id: string, fallback: number) => params[id]?.value ?? fallback;
    const playing = value('TRANSPORT_PLAYING', 0) >= 0.5;
    const dt = sim.lastTickSec < 0 ? 0 : Math.min(0.2, tSec - sim.lastTickSec);
    sim.lastTickSec = tSec;

    // A change of the seek parameter (as from the plugin window) moves the simulated playhead too;
    // the phone itself seeks with the mixcompare.seek command (see invokeCommand).
    const seekNorm = value('TRANSPORT_SEEK_NORM', sim.lastSeekNorm);
    if (seekNorm !== sim.lastSeekNorm) {
      sim.lastSeekNorm = seekNorm;
      sim.positionSec = seekNorm * sim.durationSec;
    }
    if (playing) {
      sim.positionSec += dt;
      const loopOn = value('TRANSPORT_LOOP_ENABLED', 0) >= 0.5;
      const start = value('LOOP_START_NORM', 0) * sim.durationSec;
      const end = value('LOOP_END_NORM', 1) * sim.durationSec;
      if (loopOn && end > start && sim.positionSec >= end) sim.positionSec = start;
      if (sim.positionSec >= sim.durationSec) sim.positionSec = 0;
    }

    // Position at about 10 Hz, as the plugin sends it.
    const rounded = Math.round(sim.positionSec * 10) / 10;
    const statePatch =
      Math.abs(rounded - sim.lastSentPosition) >= 0.1 && Math.round(tSec * 30) % 3 === 0
        ? { positionSec: rounded }
        : undefined;
    if (statePatch) sim.lastSentPosition = rounded;
    return { levels: demoLevels(tSec, playing), statePatch };
  },
  invokeCommand: (request) => {
    if (request.command === 'mixcompare.selectTrack') {
      const track = DEMO_PLAYLIST.find((t) => t.id === request.args.trackId);
      if (!track) return null;
      sim.durationSec = track.durationSec;
      sim.positionSec = 0;
      sim.lastSentPosition = 0;
      return { activeTrackId: track.id, durationSec: track.durationSec, positionSec: 0 };
    }
    if (request.command === 'mixcompare.seek') {
      sim.positionSec = Math.min(sim.durationSec, Math.max(0, request.args.positionSec));
      sim.lastSentPosition = sim.positionSec;
      return { positionSec: sim.positionSec };
    }
    if (request.command === 'mixcompare.meteringReset') {
      sim.hostHold = -70;
      sim.playlistHold = -70;
      return {};
    }
    return null;
  },
};
