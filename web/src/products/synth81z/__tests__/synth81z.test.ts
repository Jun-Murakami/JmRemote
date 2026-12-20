import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { validate } from '../../../protocol/__tests__/protocolFixtures';
import type { JsonObject, Synth81ZState } from '../../../protocol/types';
import { buildBrowserItems, compileRules, sourceOf } from '../../presetBrowser/model';
import { synth81zCommands } from '../browser';
import { createDemoSnapshot, DEMO_META, demoInvokeCommand } from '../demo';
import { allParamIds } from '../params';
import { kindOfMode, readSynth81zState } from '../state';

const INSTANCE = '6f1d2c3b-4a59-4e8d-9c7b-1a2b3c4d5e6f';

describe('state', () => {
  it('reads the registration fixture and defaults what is missing', () => {
    const fixture = JSON.parse(
      readFileSync(
        resolve(
          __dirname,
          '../../../../../protocol/fixtures/valid/plugin-to-hub/plugin.register.synth81z.json',
        ),
        'utf-8',
      ),
    );
    const view = readSynth81zState(fixture.payload.initialState);
    expect(view.mode).toBe('single');
    expect(view.voice.presets.length).toBe(3);
    expect(view.performance.presets.length).toBe(2);
    expect(view.voice.current).toEqual({
      path: '- Saif Sameer/Bass/Grudger.81v',
      name: 'Grudger',
    });
    expect(view.voice.favorites).toEqual(['Lead/LD Sync.81v']);
    expect(view.performance.favorites).toEqual([]);
    expect(view.restore).toEqual({ kind: 'voice', name: 'Grudger' });
    expect(readSynth81zState(undefined)).toMatchObject({
      mode: 'single',
      voice: { presets: [], favorites: [], current: { path: null } },
      restore: null,
    });
  });

  it('a mode shows its own list', () => {
    expect(kindOfMode('single')).toBe('voice');
    expect(kindOfMode('performance')).toBe('performance');
  });

  it('the demo snapshot is a valid Synth81zState', () => {
    expect(validate('Synth81zState', createDemoSnapshot().state).errors).toBe('');
  });
});

describe('rows', () => {
  it('built-ins sit in Factory, artist folders are their own source', () => {
    const rules = compileRules(DEMO_META);
    expect(sourceOf({ path: '- Initialize/Init SINGLE.81p', isBuiltin: true }, rules).key).toBe(
      'factory',
    );
    expect(sourceOf({ path: '- Demo Artist/x.81v', isFactory: true }, rules)).toMatchObject({
      kind: 'artist',
      label: 'Demo Artist',
    });
    const items = buildBrowserItems(
      [
        { name: 'Init', path: 'builtin:init', isBuiltin: true },
        { name: 'EP_Soft', path: '- Demo Artist/EP_Soft.81v', isFactory: true },
        { name: 'Warm Pad', path: 'Pad & Strings/Warm Pad.81v', isFactory: true },
      ],
      rules,
    );
    expect(items.map((i) => [i.name, i.tags])).toEqual([
      ['Warm Pad', ['Pad & Strings']],
      ['Init', []],
      ['EP_Soft', ['Keyboard']],
    ]);
  });
});

describe('commands', () => {
  it('every command the phone sends is a valid command.invoke', () => {
    for (const kind of ['voice', 'performance'] as const) {
      const c = synth81zCommands(kind);
      for (const request of [
        c.load('Bass/x.81v'),
        c.setFavorite('Bass/x.81v', true),
        c.addRecent('Bass/x.81v'),
        c.setNavScope(['Bass/x.81v']),
        c.setNavScope(null),
        c.setTags('Bass/x.81v', ['Bass']),
        c.setTags('Bass/x.81v', null),
        c.captureRestore(),
        c.restore(),
        c.discardRestore(),
        { command: 'synth81z.selectMode', args: { mode: 'performance' } },
      ]) {
        const message = {
          v: 1,
          type: 'command.invoke',
          id: 'cmd-1',
          payload: { instanceId: INSTANCE, ...request },
        };
        expect(validate('ClientToHubMessage', message).errors, request.command).toBe('');
      }
    }
  });
});

describe('demo commands', () => {
  const state = () => createDemoSnapshot().state as JsonObject;
  const run = (command: string, args: unknown, s: JsonObject) =>
    demoInvokeCommand({ command, args }, s) as Partial<Synth81ZState> | null;

  it('a Performance makes the plugin PERFORMANCE, a Voice brings it back to SINGLE', () => {
    const s = state();
    const perf = run(
      'synth81z.loadPreset',
      { kind: 'performance', path: 'Keyboard/EP Stack.81p' },
      s,
    );
    expect(perf?.mode).toBe('performance');
    expect(perf?.current?.performance).toEqual({ path: 'Keyboard/EP Stack.81p', name: 'EP Stack' });
    expect(perf?.current?.voice.name).toBe('Tine Piano');
    const voice = run('synth81z.loadPreset', { kind: 'voice', path: 'Bass/Solid Bass.81v' }, s);
    expect(voice?.mode).toBe('single');
    expect(run('synth81z.loadPreset', { kind: 'voice', path: 'nope.81v' }, s)).toBeNull();
    // PERFORMANCE brings the kept Performance's mixer along.
    const toPerf = run('synth81z.selectMode', { mode: 'performance' }, s);
    expect(toPerf).toMatchObject({ mode: 'performance' });
    expect(toPerf?.mixer).not.toBeNull();
  });

  it('★ and Recent are per kind', () => {
    const s = state();
    expect(
      run('synth81z.setFavorite', { kind: 'performance', path: 'a.81p', favorite: true }, s)
        ?.favorites,
    ).toEqual({ voice: ['Keyboard/Glass EP.81v', 'My Bell.81v'], performance: ['a.81p'] });
    expect(
      run('synth81z.addRecent', { kind: 'voice', path: 'Bass/Solid Bass.81v' }, s)?.recent,
    ).toEqual({
      voice: ['Bass/Solid Bass.81v', 'Keyboard/Tine Piano.81v'],
      performance: [],
    });
  });

  it('the restore point belongs to its mode', () => {
    const s = state();
    expect(run('synth81z.captureRestore', {}, s)).toEqual({
      restore: { kind: 'voice', name: 'Tine Piano' },
    });
    expect(run('synth81z.restore', {}, { ...s, mode: 'performance' })).toBeNull();
    expect(run('synth81z.restore', {}, s)?.current?.voice).toEqual({
      path: 'Keyboard/Tine Piano.81v',
      name: 'Tine Piano',
    });
    expect(run('synth81z.discardRestore', {}, s)).toEqual({ restore: null });
  });

  it('tags are written per kind, never on a built-in', () => {
    const s = state();
    const tagged = run(
      'synth81z.setTags',
      { kind: 'performance', path: 'Live Set/Song A.81p', tags: ['Lead'] },
      s,
    );
    expect(
      tagged?.performances?.presets.find((e) => e.path === 'Live Set/Song A.81p')?.tags,
    ).toEqual(['Lead']);
    expect(
      run(
        'synth81z.setTags',
        { kind: 'performance', path: '- Initialize/Init SINGLE.81p', tags: [] },
        s,
      ),
    ).toBeNull();
  });
});

describe('params', () => {
  it("lists the plugin's 161 IParams once each, with the effect rack ids of Synth-80", () => {
    const ids = allParamIds();
    expect(ids.length).toBe(161);
    expect(new Set(ids).size).toBe(161);
    expect(ids.slice(0, 2)).toEqual(['OP1_OPERATOR_ENABLE', 'OP1_WAVEFORM']);
    expect(ids).toContain('SLOT5_P7');
    expect(ids[ids.length - 1]).toBe('FX_MASTER_BYPASS');
  });
});
