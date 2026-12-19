import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { validate } from '../../../protocol/__tests__/protocolFixtures';
import type { JsonObject, Synth80PresetEntry, Synth80State } from '../../../protocol/types';
import {
  buildBrowserItems,
  buildSourceGroups,
  compileRules,
  countWith,
  duplicateNameHints,
  EMPTY_FILTER,
  type FilterContext,
  filterItems,
  resolveTags,
  scopeLabel,
  sourceOf,
  splitNamePrefix,
} from '../../presetBrowser/model';
import { resetBrowserStoreForTest, syncNavScope } from '../../presetBrowser/store';
import { SYNTH80_COMMANDS } from '../browser';
import { createDemoSnapshot, DEMO_META, demoInvokeCommand } from '../demo';
import { readSynth80State } from '../state';

const rules = compileRules(DEMO_META);
const entry = (path: string, extra: Partial<Synth80PresetEntry> = {}): Synth80PresetEntry => ({
  name: (path.split('/').pop() ?? path).replace(/\.80p$/, ''),
  path,
  ...extra,
});
const noCtx: FilterContext = { favorites: new Set(), recent: [] };

describe('tags (as Synth-80 presetTags)', () => {
  it('uses meta.tags first, then the deepest aliased folder, then a name prefix', () => {
    expect(resolveTags(entry('Bass/x.80p', { tags: ['Lead', 'Nope', 'Bass'] }), rules)).toEqual({
      tags: ['Bass', 'Lead'],
      origin: 'meta',
    });
    expect(resolveTags(entry('Bass/x.80p', { tags: [] }), rules)).toEqual({
      tags: [],
      origin: 'meta',
    });
    expect(resolveTags(entry('- Demo Artist/Leads/Pads/x.80p'), rules).tags).toEqual([
      'Pad & Strings',
    ]);
    expect(resolveTags(entry('- Bass/x.80p'), rules).tags).toEqual(['Bass']); // "- " stripped
    expect(resolveTags(entry('Live/BS_Round.80p'), rules)).toEqual({
      tags: ['Bass'],
      origin: 'prefix',
    });
    expect(resolveTags(entry('Live/Thing.80p'), rules)).toEqual({ tags: [], origin: 'none' });
    expect(
      resolveTags(entry('builtin:init', { isBuiltin: true, name: 'Init' }), rules).tags,
    ).toEqual([]);
  });

  it('splits only known prefixes', () => {
    expect(splitNamePrefix('BS_Big01', rules)).toEqual({
      prefix: 'BS_',
      rest: 'Big01',
      tag: 'Bass',
    });
    expect(splitNamePrefix('LD Sync', rules)).toEqual({ prefix: 'LD ', rest: 'Sync', tag: 'Lead' });
    expect(splitNamePrefix('XX_Thing', rules).prefix).toBe('');
    expect(splitNamePrefix('Bass', rules).prefix).toBe('');
  });

  it('survives a missing or broken presetMeta', () => {
    const none = compileRules(undefined);
    expect(resolveTags(entry('Bass/x.80p'), none).tags).toEqual([]);
    const broken = compileRules({ ...DEMO_META, prefixPattern: '([' });
    expect(splitNamePrefix('BS_Big01', broken).prefix).toBe('');
  });
});

describe('sources and order', () => {
  it('tells factory, artist and user apart', () => {
    expect(sourceOf(entry('Bass/x.80p', { isFactory: true }), rules).kind).toBe('factory');
    expect(sourceOf(entry('- Demo Artist/x.80p', { isFactory: true }), rules)).toMatchObject({
      kind: 'artist',
      label: 'Demo Artist',
      key: 'artist:- Demo Artist',
    });
    expect(sourceOf(entry('- Demo Artist/x.80p'), rules).kind).toBe('user'); // not shipped
    expect(sourceOf(entry('builtin:init', { isBuiltin: true }), rules).kind).toBe('factory');
  });

  it('orders factory (Init last), then artists by name, then user', () => {
    const items = buildBrowserItems(
      [
        entry('Mine.80p'),
        entry('builtin:init', { isBuiltin: true, name: 'Init' }),
        entry('- Zed/a.80p', { isFactory: true }),
        entry('Bass/b.80p', { isFactory: true }),
        entry('- Amy/c.80p', { isFactory: true }),
      ],
      rules,
    );
    expect(items.map((i) => i.path)).toEqual([
      'Bass/b.80p',
      'builtin:init',
      '- Amy/c.80p',
      '- Zed/a.80p',
      'Mine.80p',
    ]);
    expect(buildSourceGroups(items, rules).map((g) => g.source.label)).toEqual([
      'Factory',
      'Amy',
      'Zed',
      'User',
    ]);
  });
});

describe('filters', () => {
  const library = (createDemoSnapshot().state as unknown as Synth80State).library.patches;
  const items = buildBrowserItems(library, rules);

  it('ORs tags in a row, ANDs rows and search words', () => {
    const pads = filterItems(items, { ...EMPTY_FILTER, tags: ['Pad & Strings'] }, noCtx);
    expect(pads.length).toBe(7);
    const padsOrBass = filterItems(
      items,
      { ...EMPTY_FILTER, tags: ['Pad & Strings', 'Bass'] },
      noCtx,
    );
    expect(padsOrBass.length).toBeGreaterThan(pads.length);
    const dualPads = filterItems(
      items,
      { ...EMPTY_FILTER, tags: ['Pad & Strings'], keyModes: ['dual'] },
      noCtx,
    );
    expect(dualPads.every((i) => i.keyModeGroup === 'dual')).toBe(true);
    expect(
      filterItems(items, { ...EMPTY_FILTER, query: 'glass pad' }, noCtx).map((i) => i.name),
    ).toEqual(['Glass Pad']);
    // Folder names and Key Mode are searchable too.
    expect(
      filterItems(items, { ...EMPTY_FILTER, query: 'live dual' }, noCtx).map((i) => i.name),
    ).toEqual(['Night Pad']);
  });

  it('counts a chip under the other rows', () => {
    const filter = { ...EMPTY_FILTER, keyModes: ['dual' as const] };
    const n = countWith(items, filter, noCtx, { tags: ['Pad & Strings'] });
    expect(n).toBe(filterItems(items, { ...filter, tags: ['Pad & Strings'] }, noCtx).length);
  });

  it('keeps Recent newest first and folders with their subfolders', () => {
    const ctx: FilterContext = {
      favorites: new Set(['My Lead.80p']),
      recent: ['Bass/Sub Pulse.80p', 'Lead/Solo Saw.80p'],
    };
    expect(
      filterItems(items, { ...EMPTY_FILTER, source: { kind: 'recent' } }, ctx).map((i) => i.path),
    ).toEqual(ctx.recent);
    expect(
      filterItems(items, { ...EMPTY_FILTER, source: { kind: 'favorites' } }, ctx).map(
        (i) => i.path,
      ),
    ).toEqual(['My Lead.80p']);
    const art = filterItems(
      items,
      {
        ...EMPTY_FILTER,
        source: { kind: 'source', key: 'artist:- Second Artist', folder: 'Brass & Poly' },
      },
      ctx,
    );
    expect(art.length).toBe(2);
  });

  it('keeps a sticky row until another is picked', () => {
    const out = filterItems(
      items,
      { ...EMPTY_FILTER, tags: ['Woodwinds'] },
      noCtx,
      'Bass/Deep Square.80p',
    );
    expect(out.some((i) => i.path === 'Bass/Deep Square.80p')).toBe(true);
  });

  it('names the scope as the plugin', () => {
    expect(
      scopeLabel(
        { ...EMPTY_FILTER, tags: ['Bass', 'Lead'], keyModes: ['dual'], query: 'bell' },
        items,
        rules,
      ),
    ).toBe('Bass / Lead · Dual · “bell”');
    expect(scopeLabel({ ...EMPTY_FILTER, source: { kind: 'favorites' } }, items, rules)).toBe('★');
  });

  it('tells same names apart by where they live', () => {
    const hints = duplicateNameHints(items, rules);
    expect(hints.get('Brass & Poly/Soft Horns.80p')).toBe('Factory/Brass & Poly');
    expect(hints.get('- Second Artist/Brass & Poly/Soft Horns.80p')).toBe(
      'Second Artist/Brass & Poly',
    );
    expect(hints.has('Lead/Sync Lead.80p')).toBe(false);
  });
});

describe('state', () => {
  it('reads the registration fixture and defaults what is missing', () => {
    const fixture = JSON.parse(
      readFileSync(
        resolve(
          __dirname,
          '../../../../../protocol/fixtures/valid/plugin-to-hub/plugin.register.synth80.json',
        ),
        'utf-8',
      ),
    );
    const view = readSynth80State(fixture.payload.initialState);
    expect(view.patches.length).toBe(3);
    expect(view.current).toEqual({ path: '- valsound/Bass/BS_Big01.80p', name: 'BS_Big01' });
    expect(view.restore).toBeNull();
    expect(readSynth80State(undefined)).toMatchObject({
      patches: [],
      favorites: [],
      current: { path: null },
    });
  });

  it('the demo snapshot is a valid Synth80State', () => {
    expect(validate('Synth80State', createDemoSnapshot().state).errors).toBe('');
  });
});

describe('demo commands', () => {
  const state = () => createDemoSnapshot().state as JsonObject;
  it('load, ★, Recent, restore and tags change the state as the plugin would', () => {
    const s = state();
    expect(
      demoInvokeCommand({ command: 'synth80.loadPatch', args: { path: 'Bass/Sub Pulse.80p' } }, s),
    ).toEqual({
      current: { path: 'Bass/Sub Pulse.80p', name: 'Sub Pulse' },
    });
    expect(
      demoInvokeCommand({ command: 'synth80.loadPatch', args: { path: 'nope.80p' } }, s),
    ).toBeNull();
    expect(
      demoInvokeCommand({ command: 'synth80.setFavorite', args: { path: 'a', favorite: true } }, s),
    ).toEqual({
      favorites: ['Pad & Strings/Warm Strings.80p', 'My Lead.80p', 'a'],
    });
    expect(
      demoInvokeCommand(
        { command: 'synth80.addRecent', args: { path: 'Bass/Rubber Bass.80p' } },
        s,
      ),
    ).toEqual({
      recent: ['Bass/Rubber Bass.80p', 'Lead/Sync Lead.80p'],
    });
    expect(demoInvokeCommand({ command: 'synth80.captureRestore', args: {} }, s)).toEqual({
      restore: { name: 'Sync Lead' },
    });
    expect(demoInvokeCommand({ command: 'synth80.restore', args: {} }, s)).toEqual({
      current: { path: 'Lead/Sync Lead.80p', name: 'Sync Lead' },
    });
    const tagged = demoInvokeCommand(
      { command: 'synth80.setTags', args: { path: 'Live Set/Song Intro.80p', tags: ['Lead'] } },
      s,
    );
    const lib = (tagged as unknown as Synth80State).library.patches;
    expect(lib.find((e) => e.path === 'Live Set/Song Intro.80p')?.tags).toEqual(['Lead']);
    expect(
      demoInvokeCommand(
        { command: 'synth80.setTags', args: { path: 'builtin:init', tags: ['Lead'] } },
        s,
      ),
    ).toBeNull();
  });
});

describe('◀▶ scope', () => {
  afterEach(resetBrowserStoreForTest);
  it('is sent when it changes, and not when it would not fit in a message', () => {
    const invoke = vi.fn();
    syncNavScope('i1', ['a', 'b'], SYNTH80_COMMANDS.setNavScope, invoke);
    syncNavScope('i1', ['a', 'b'], SYNTH80_COMMANDS.setNavScope, invoke);
    expect(invoke).toHaveBeenCalledTimes(1);
    syncNavScope('i1', null, SYNTH80_COMMANDS.setNavScope, invoke);
    expect(invoke).toHaveBeenLastCalledWith({
      command: 'synth80.setNavScope',
      args: { paths: null },
    });
    const huge = Array.from({ length: 4000 }, (_, i) => `Folder/Some long preset name ${i}.80p`);
    syncNavScope('i1', huge, SYNTH80_COMMANDS.setNavScope, invoke);
    // Too big for one message: the scope stays library-wide (null was already sent).
    expect(invoke).toHaveBeenCalledTimes(2);
  });
});
