// Demo Mode (docs/05 §2): the phone UI runs without a hub against simulated instances, also while
// it waits for the hub (which ends Demo Mode when it answers), and from the empty list of a
// connected phone (until the user leaves it). Core drives
// the session (instance list, subscribe, gestures, meters); each simulated instance only supplies
// what the plugin would: its snapshot, the display text for a value, meter levels, and how it
// reacts to its own commands. Product demos live next to their views in src/products/.

import type {
  CommandRequest,
  InstanceSnapshot,
  JsonObject,
  ParamDescriptor,
  PublicInstanceInfo,
} from '../../protocol/types';

export interface DemoTickInput {
  /** Seconds since Demo Mode started. */
  tSec: number;
  params: Readonly<Record<string, ParamDescriptor>>;
  /** True while the user is dragging this parameter (a simulated DAW must not fight the finger). */
  isGesturing: (paramId: string) => boolean;
}

export interface DemoTickOutput {
  /** One FrameType 1 frame: a level per `meterLayout.levelFields` entry. */
  levels?: readonly number[];
  /** One FrameType 2 frame: Pre then Post spectrum bytes (`meterLayout.spectrumBins` each). */
  spectrum?: Uint8Array;
  /** Plugin-side value changes (e.g. a parameter the plugin moves by itself). */
  paramChanges?: readonly { id: string; value: number }[];
  /** A `state.update` patch (e.g. MixCompare's playback position while playing). */
  statePatch?: JsonObject;
}

export interface DemoInstance {
  /** As listed in `instances.list`. */
  info: PublicInstanceInfo;
  /** A full (non-compact) `instance.snapshot` payload for `info.instanceId`. */
  createSnapshot: () => InstanceSnapshot;
  /** The display text the plugin would report for a normalized value. */
  formatDisplayText: (paramId: string, norm: number) => string;
  /** Called at about 30 Hz while the instance is open. */
  tick?: (input: DemoTickInput) => DemoTickOutput;
  /** Product commands (`command.invoke`): returns a state patch to merge, or null to ignore. */
  invokeCommand?: (request: CommandRequest, state: JsonObject) => JsonObject | null;
}
