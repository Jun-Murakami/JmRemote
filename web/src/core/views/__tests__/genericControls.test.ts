// Descriptor → control mapping of the generic fallback view (ADR-09).

import { describe, expect, it } from 'vitest';
import type { ParamDescriptor } from '../../../protocol/types';
import { formatGenericDisplayText, genericDemoInstance } from '../../demo/__tests__/genericDemo';
import { enumIndex, enumNorm } from '../../params';
import { controlForParam } from '../genericControls';

function param(overrides: Partial<ParamDescriptor>): ParamDescriptor {
  return {
    id: 'P',
    name: 'Param',
    kind: 'float',
    defaultNorm: 0,
    value: 0,
    displayText: '',
    ...overrides,
  };
}

describe('controlForParam', () => {
  it('maps float to a fader', () => {
    expect(controlForParam(param({ kind: 'float', value: 0.3 }))).toEqual({ type: 'fader' });
  });

  it('maps bool to a toggle that is on from 0.5', () => {
    expect(controlForParam(param({ kind: 'bool', value: 0 }))).toEqual({
      type: 'toggle',
      on: false,
    });
    expect(controlForParam(param({ kind: 'bool', value: 0.49 }))).toMatchObject({ on: false });
    expect(controlForParam(param({ kind: 'bool', value: 0.5 }))).toMatchObject({ on: true });
    expect(controlForParam(param({ kind: 'bool', value: 1 }))).toMatchObject({ on: true });
  });

  it('maps enum to segmented buttons, one per label, at index / (count - 1)', () => {
    const labels = ['Clean', 'Warm', 'Crunch'];
    expect(controlForParam(param({ kind: 'enum', labels, value: 0.5 }))).toEqual({
      type: 'segmented',
      options: [
        { label: 'Clean', norm: 0 },
        { label: 'Warm', norm: 0.5 },
        { label: 'Crunch', norm: 1 },
      ],
      selected: 1,
    });
    expect(controlForParam(param({ kind: 'enum', labels, value: 0.8 }))).toMatchObject({
      selected: 2,
    });
  });

  it('falls back to a fader for an enum without usable labels', () => {
    expect(controlForParam(param({ kind: 'enum' }))).toEqual({ type: 'fader' });
    expect(controlForParam(param({ kind: 'enum', labels: [] }))).toEqual({ type: 'fader' });
    expect(controlForParam(param({ kind: 'enum', labels: ['Only'] }))).toEqual({ type: 'fader' });
  });

  it('treats an unknown kind (a newer plugin) as float', () => {
    const future = param({ value: 0.4 });
    (future as { kind: string }).kind = 'curve';
    expect(controlForParam(future)).toEqual({ type: 'fader' });
  });
});

describe('enum normalization', () => {
  it('round-trips every index and clamps out-of-range values', () => {
    for (const count of [2, 3, 7, 128]) {
      for (let i = 0; i < count; i += 1) expect(enumIndex(enumNorm(i, count), count)).toBe(i);
    }
    expect(enumIndex(-1, 3)).toBe(0);
    expect(enumIndex(2, 3)).toBe(2);
    expect(enumIndex(Number.NaN, 3)).toBe(0);
    expect(enumIndex(0.7, 1)).toBe(0);
    expect(enumNorm(0, 1)).toBe(0);
  });
});

describe('generic demo instance', () => {
  it('has a parameter of every kind the generic view draws', () => {
    const snapshot = genericDemoInstance.createSnapshot();
    const types = snapshot.params.map((p) => controlForParam(p as ParamDescriptor).type);
    expect(new Set(types)).toEqual(new Set(['fader', 'toggle', 'segmented']));
  });

  it('formats display texts like a plugin would', () => {
    expect(formatGenericDisplayText(param({ kind: 'bool' }), 1)).toBe('On');
    expect(formatGenericDisplayText(param({ kind: 'bool', labels: ['A', 'B'] }), 0)).toBe('A');
    expect(formatGenericDisplayText(param({ kind: 'enum', labels: ['x', 'y', 'z'] }), 1)).toBe('z');
    expect(formatGenericDisplayText(param({ minReal: -24, maxReal: 24, unit: 'dB' }), 0.75)).toBe(
      '12.0 dB',
    );
    expect(formatGenericDisplayText(param({}), 0.25)).toBe('25%');
    expect(genericDemoInstance.formatDisplayText('MODE', 0.5)).toBe('Warm');
  });
});
