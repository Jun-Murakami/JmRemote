import { describe, expect, it } from 'vitest';
import type { JsonObject } from '../../../protocol/types';
import { createDemoSnapshot, demoInvokeCommand } from '../demo';
import { PERFORMANCE_PAGES } from '../editor/modes';
import { applyDemoMixerCommand, createDemoMixer } from '../mixer/demoMixer';
import {
  delayTimeLabel,
  lfoLabel,
  maxNotesLimit,
  noteName,
  panLabel,
  readMixer,
  receiveChannelLabel,
} from '../mixer/model';

describe('Synth81Z mixer model', () => {
  it('reads the mixer defensively (null without one, 8 parts and 55 effect bytes)', () => {
    expect(readMixer(null)).toBeNull();
    expect(readMixer({})).toBeNull();
    const m = readMixer({ generation: '3', parts: [{ name: 'A', maxNotes: 99, pan: -500 }] });
    expect(m?.parts).toHaveLength(8);
    expect(m?.parts[0]).toMatchObject({ name: 'A', maxNotes: 32, pan: -100, detune: 7 });
    expect(m?.common.effectData).toHaveLength(55);
  });

  it('labels values as the plugin does', () => {
    expect(noteName(0)).toBe('C-2');
    expect(noteName(60)).toBe('C3');
    expect(noteName(127)).toBe('G8');
    expect(receiveChannelLabel(0)).toBe('1');
    expect(receiveChannelLabel(16)).toBe('OMNI');
    expect(panLabel(-40)).toBe('L40');
    expect(panLabel(0)).toBe('C');
    expect(delayTimeLabel(0)).toBe('0.01 s');
    expect(delayTimeLabel(127)).toBe('1.28 s');
    const own = createDemoMixer().parts[0];
    expect(lfoLabel(own)).toBe('Own');
    expect(lfoLabel({ ...own, lfoOwn: false, lfoSelect: 3 })).toBe('Vib');
  });

  it('keeps the Max Notes total within the polyphony; over it a part may only go down', () => {
    const m = createDemoMixer(); // 6 + 2 + 4 + 2 of 16
    expect(maxNotesLimit(m, 0)).toBe(8);
    expect(maxNotesLimit(m, 4)).toBe(2);
    const over = { ...m, polyphony: 8 };
    expect(maxNotesLimit(over, 0)).toBe(6);
  });

  it('lists the PERFORMANCE pages', () => {
    expect(PERFORMANCE_PAGES.map((p) => p.label)).toEqual(['MIXER', 'OPTION', 'EFFECT']);
  });
});

describe('Synth81Z demo mixer', () => {
  const voices = createDemoSnapshot().state as unknown as {
    voices: { presets: { name: string; path: string }[] };
  };

  it('applies part edits as raw values (pan 0..200, mute 0 / 1)', () => {
    const m = createDemoMixer();
    const edit = (field: string, value: number, part = 0) =>
      applyDemoMixerCommand(
        m,
        { command: 'synth81z.editPart', args: { generation: m.generation, part, field, value } },
        voices.voices.presets,
      );
    expect(edit('pan', 130)?.parts[0].pan).toBe(30);
    expect(edit('mute', 1)?.parts[0].mute).toBe(true);
    expect(edit('lfoOwn', 0)?.parts[0].lfoOwn).toBe(false);
    // Max Notes stops at what the polyphony leaves.
    expect(edit('maxNotes', 20)?.parts[0].maxNotes).toBe(8);
    // Another Performance's generation is refused.
    expect(
      applyDemoMixerCommand(
        m,
        {
          command: 'synth81z.editPart',
          args: { generation: 'x', part: 0, field: 'pan', value: 0 },
        },
        voices.voices.presets,
      ),
    ).toBeNull();
  });

  it('applies common edits, solo and the voice ◀ ▶', () => {
    const m = createDemoMixer();
    const run = (command: string, args: Record<string, unknown>) =>
      applyDemoMixerCommand(m, { command, args }, voices.voices.presets);
    expect(
      run('synth81z.editCommon', { generation: '1', field: 'effectSelect', value: 2 })?.common
        .effectSelect,
    ).toBe(2);
    expect(
      run('synth81z.editCommon', { generation: '1', field: 'effectData', index: 3, value: 80 })
        ?.common.effectData[3],
    ).toBe(80);
    expect(
      run('synth81z.editCommon', { generation: '1', field: 'multiTimbral', value: 0 })
        ?.multiTimbral,
    ).toBe(false);
    expect(run('synth81z.setSolo', { part: 3 })?.solo).toBe(3);
    const stepped = run('synth81z.stepPartVoice', { generation: '1', part: 0, direction: 1 });
    expect(stepped?.parts[0].name).not.toBe('Tine Piano');
    expect(stepped?.parts[0].edited).toBe(false);
  });

  it('has a mixer only in PERFORMANCE', () => {
    const state = createDemoSnapshot().state as JsonObject;
    expect(state.mixer).toBeNull();
    const perf = demoInvokeCommand(
      { command: 'synth81z.selectMode', args: { mode: 'performance' } },
      state,
    );
    expect(readMixer(perf?.mixer)).not.toBeNull();
    const single = demoInvokeCommand(
      { command: 'synth81z.selectMode', args: { mode: 'single' } },
      { ...state, ...perf },
    );
    expect(single?.mixer).toBeNull();
  });
});

describe('Synth81Z part voices (Open Browser / From Single / Edit in Single)', () => {
  const state = () => {
    const s = createDemoSnapshot().state as JsonObject;
    const perf = demoInvokeCommand(
      { command: 'synth81z.selectMode', args: { mode: 'performance' } },
      s,
    );
    return { ...s, ...perf } as JsonObject;
  };

  it('reads the part voice path (null when it did not come from the library)', () => {
    const m = readMixer(state().mixer);
    expect(m?.parts[0].path).toBe('Keyboard/Tine Piano.81v');
    expect(m?.parts[2].path).toBeNull();
    expect(readMixer({ parts: [{ path: '' }] })?.parts[0].path).toBeNull();
  });

  it('loads a library voice into a part, and takes the SINGLE voice into one', () => {
    const s = state();
    const loaded = demoInvokeCommand(
      {
        command: 'synth81z.loadPartVoice',
        args: { generation: '1', part: 2, path: 'Keyboard/Glass EP.81v' },
      },
      s,
    );
    expect(readMixer(loaded?.mixer)?.parts[2]).toMatchObject({
      name: 'Glass EP',
      path: 'Keyboard/Glass EP.81v',
      edited: false,
    });
    const captured = demoInvokeCommand(
      { command: 'synth81z.capturePartVoice', args: { generation: '1', part: 5 } },
      s,
    );
    expect(readMixer(captured?.mixer)?.parts[5]).toMatchObject({
      name: 'Tine Piano',
      path: 'Keyboard/Tine Piano.81v',
    });
  });

  it("Edit in Single switches to SINGLE with the part's voice", () => {
    const next = demoInvokeCommand(
      { command: 'synth81z.editPartVoiceInSingle', args: { part: 1 } },
      state(),
    );
    expect(next).toMatchObject({
      mode: 'single',
      mixer: null,
      current: { voice: { path: 'Bass/Solid Bass.81v', name: 'Solid Bass' } },
    });
  });

  it('steps only through a library folder', () => {
    const s = state();
    const step = (part: number) =>
      demoInvokeCommand(
        { command: 'synth81z.stepPartVoice', args: { generation: '1', part, direction: 1 } },
        s,
      );
    expect(readMixer(step(0)?.mixer)?.parts[0].path).toMatch(/^Keyboard\//);
    // The hardware's voice has no folder.
    expect(step(2)).toBeNull();
  });
});
