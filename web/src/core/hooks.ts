// What product views use to talk to the open instance. Everything goes through the core store, so
// gestures always take the begin → set → end path with rAF throttling and echo suppression, and
// no view touches the WebSocket.

import { useMemo } from 'react';
import type {
  CommandRequest,
  JsonObject,
  ParamDescriptor,
  PublicInstanceInfo,
} from '../protocol/types';
import { useInstancePart } from './instancePart';
import { switchScreen } from './screenTransition';
import { type CommandOutcome, useRemoteStore } from './store/remoteStore';

export interface ParamControl {
  /** Current definition and value; undefined until the snapshot lists the parameter. */
  param: ParamDescriptor | undefined;
  /** Continuous gestures (faders): begin on touch, set while dragging, end on release. */
  begin: () => void;
  set: (norm: number) => void;
  end: () => void;
  /**
   * A discrete change (button, toggle, choice) as one whole gesture: begin → set → end.
   * Ignored while the instance is missing (docs/05 §2: controls lock when the plugin is gone).
   */
  commit: (norm: number) => void;
}

/** One parameter of the open instance. Re-renders only when that parameter changes. */
export function useParam(id: string): ParamControl {
  const paramId = useInstancePart().paramPrefix + id;
  const param = useRemoteStore((s) => s.params[paramId]);
  const beginParam = useRemoteStore((s) => s.beginParam);
  const setParam = useRemoteStore((s) => s.setParam);
  const endParam = useRemoteStore((s) => s.endParam);
  const actions = useMemo(
    () => ({
      begin: () => beginParam(paramId),
      set: (norm: number) => setParam(paramId, norm),
      end: () => endParam(paramId),
      commit: (norm: number) => {
        if (useRemoteStore.getState().activeInstanceMissing) return;
        beginParam(paramId);
        setParam(paramId, norm);
        endParam(paramId);
      },
    }),
    [paramId, beginParam, setParam, endParam],
  );
  return { param, ...actions };
}

/**
 * A value derived from one parameter, for a view that needs only part of it (an index, an on/off
 * flag). Re-renders only when what `select` returns changes (Object.is), not on every change of the
 * parameter, so a drag of that parameter doesn't redraw the view until the derived value moves.
 * `select` must return a primitive or a stable reference.
 */
export function useParamSelect<T>(
  id: string,
  select: (param: ParamDescriptor | undefined) => T,
): T {
  const paramId = useInstancePart().paramPrefix + id;
  return useRemoteStore((s) => select(s.params[paramId]));
}

export interface ParamAccess {
  /** The parameter as the store holds it now (outside render: no re-render on change). */
  get: (paramId: string) => ParamDescriptor | undefined;
  /** A discrete change as one whole gesture (as ParamControl.commit). */
  commit: (paramId: string, norm: number) => void;
  /** A continuous gesture on any parameter (as ParamControl.begin / set / end). */
  begin: (paramId: string) => void;
  set: (paramId: string, norm: number) => void;
  end: (paramId: string) => void;
}

/**
 * Reads and writes any parameter of the open instance from event handlers, for edits that touch
 * several parameters at once (e.g. a product keeping two of them in step). Views still render
 * from useParam; this does not subscribe to anything.
 */
export function useParamAccess(): ParamAccess {
  const { paramPrefix } = useInstancePart();
  const beginParam = useRemoteStore((s) => s.beginParam);
  const setParam = useRemoteStore((s) => s.setParam);
  const endParam = useRemoteStore((s) => s.endParam);
  return useMemo(
    () => ({
      get: (id: string) => useRemoteStore.getState().params[paramPrefix + id],
      commit: (id: string, norm: number) => {
        if (useRemoteStore.getState().activeInstanceMissing) return;
        const paramId = paramPrefix + id;
        beginParam(paramId);
        setParam(paramId, norm);
        endParam(paramId);
      },
      begin: (id: string) => beginParam(paramPrefix + id),
      set: (id: string, norm: number) => setParam(paramPrefix + id, norm),
      end: (id: string) => endParam(paramPrefix + id),
    }),
    [paramPrefix, beginParam, setParam, endParam],
  );
}

/**
 * Calls `listener` whenever any parameter of the open instance changes, until the returned
 * function is called. For drawing outside React (a canvas that follows many parameters reads them
 * with ParamAccess.get on its own frame instead of re-rendering on each change).
 */
export function subscribeParamChanges(listener: () => void): () => void {
  return useRemoteStore.subscribe((s, prev) => {
    if (s.params !== prev.params) listener();
  });
}

/** Parameter IDs of the open instance in snapshot order (the order the plugin declares them). */
export function useParamIds(): string[] {
  const params = useRemoteStore((s) => s.snapshot?.params);
  return useMemo(() => (params ?? []).map((p) => p.id), [params]);
}

export interface ActiveInstance {
  /** As listed by the hub (kept while the instance is missing). */
  info: PublicInstanceInfo | null;
  /** The plugin is gone (DAW closed, plugin removed): lock the controls and offer the way back. */
  missing: boolean;
  /** Slides back to the instance list (unsubscribes). */
  leave: () => void;
  /** Flashes the plugin's window on the PC (`ui.identify`). */
  identify: () => void;
}

export function useActiveInstance(): ActiveInstance {
  const info = useRemoteStore((s) => s.activeInstance);
  const missing = useRemoteStore((s) => s.activeInstanceMissing);
  const leaveInstance = useRemoteStore((s) => s.leaveInstance);
  const invokeCommand = useRemoteStore((s) => s.invokeCommand);
  const leave = useMemo(() => () => switchScreen('back', leaveInstance), [leaveInstance]);
  const identify = useMemo(
    () => () => invokeCommand({ command: 'ui.identify', args: {} }),
    [invokeCommand],
  );
  return { info, missing, leave, identify };
}

/** True when the list opened this synth from its preset name: start in the preset browser. */
export function useStartInPresets(): boolean {
  return useRemoteStore((s) => s.startInPresets);
}

/** The product's structured state (`instance.snapshot.state` with `state.update` patches merged). */
export function useInstanceState(): JsonObject | undefined {
  return useRemoteStore((s) => s.snapshot?.state);
}

/**
 * One top-level field of the product state. Re-renders only when that field changes, so a field
 * that moves often (MixCompare's positionSec) does not re-render the whole view.
 */
export function useInstanceStateValue(key: string): unknown {
  return useRemoteStore((s) => s.snapshot?.state?.[key]);
}

/**
 * Index of each `meterLayout.levelFields` name in the level frames of the open instance. Views
 * look fields up by name, so a plugin build with more or fewer fields still works.
 */
export function useLevelFieldIndex(): Readonly<Record<string, number>> {
  const { levelPrefix } = useInstancePart();
  const fields = useRemoteStore((s) => s.snapshot?.meterLayout.levelFields);
  return useMemo(() => {
    const index: Record<string, number> = {};
    (fields ?? []).forEach((name, i) => {
      if (name.startsWith(levelPrefix)) index[name.slice(levelPrefix.length)] = i;
    });
    return index;
  }, [fields, levelPrefix]);
}

/** Sends a product command (`command.invoke`) to the open instance. */
export function useInvokeCommand(): (request: CommandRequest) => void {
  const invokeCommand = useRemoteStore((s) => s.invokeCommand);
  return useMemo(() => (request: CommandRequest) => invokeCommand(request), [invokeCommand]);
}

/**
 * Sends a command and waits for its answer (remoteStore.requestCommand): never rejects, a lost
 * connection or no answer comes back as ok: false.
 */
export function useRequestCommand(): (request: CommandRequest) => Promise<CommandOutcome> {
  const requestCommand = useRemoteStore((s) => s.requestCommand);
  return useMemo(() => (request: CommandRequest) => requestCommand(request), [requestCommand]);
}

/** True while the phone shows Demo Mode's simulated plugins. */
export function useDemoMode(): boolean {
  return useRemoteStore((s) => s.demo);
}
