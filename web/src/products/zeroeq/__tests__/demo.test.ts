// ZeroEQ's Demo Mode data must look exactly like what the hub would send.

import { describe, expect, it } from 'vitest';
import type { DemoTickInput, DemoTickOutput } from '../../../core';
import { validate } from '../../../protocol/__tests__/protocolFixtures';
import type { CommandRequest, ParamDescriptor } from '../../../protocol/types';
import { type InstanceSnapshotMessage, PROTOCOL_VERSION } from '../../../protocol/types';
import { BANDS, bandParamId, FREQ, GAIN } from '../bands';
import { createDemoSnapshot, SPECTRUM_BINS, ZEROEQ_LEVEL_FIELDS, zeroEqDemo } from '../demo';

function tick(input: DemoTickInput): DemoTickOutput {
  if (!zeroEqDemo.tick) throw new Error('ZeroEQ demo has no tick');
  return zeroEqDemo.tick(input);
}

// The demo snapshot is never compact: every entry is a full descriptor.
const paramsOf = (): Record<string, ParamDescriptor> =>
  Object.fromEntries((createDemoSnapshot().params as ParamDescriptor[]).map((p) => [p.id, p]));

describe('ZeroEQ demo', () => {
  it('instance.snapshot built from createDemoSnapshot() is a valid HubToClientMessage', () => {
    const msg: InstanceSnapshotMessage = {
      v: PROTOCOL_VERSION,
      type: 'instance.snapshot',
      payload: createDemoSnapshot(),
    };
    expect(validate('HubToClientMessage', msg).errors).toBe('');
  });

  it('exposes the same parameters as the plugin (ZeroEQRemote.cpp)', () => {
    const ids = createDemoSnapshot().params.map((p) => p.id);
    expect(ids.slice(0, 4)).toEqual(['BYPASS', 'OUTPUT_GAIN', 'ANALYZER_MODE', 'EQ_DB_RANGE']);
    expect(ids).toHaveLength(4 + BANDS.length * 5);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('sends one level per field and a Pre + Post spectrum', () => {
    const params = paramsOf();
    const out = tick({ tSec: 1, params, isGesturing: () => false });
    expect(out.levels).toHaveLength(ZEROEQ_LEVEL_FIELDS.length);
    expect(out.spectrum).toHaveLength(SPECTRUM_BINS * 2);
    expect(createDemoSnapshot().meterLayout.spectrumBins).toBe(SPECTRUM_BINS);
  });

  it('Reset All returns every band to its default on the next tick', () => {
    const params = paramsOf();
    const request: CommandRequest = { command: 'zeroeq.resetAll', args: {} };
    zeroEqDemo.invokeCommand?.(request, {});
    const changes = tick({ tSec: 2, params, isGesturing: () => false }).paramChanges ?? [];
    const byId = Object.fromEntries(changes.map((c) => [c.id, c.value]));
    for (const d of BANDS) {
      expect(byId[bandParamId.gain(d.index)]).toBeCloseTo(GAIN.toNorm(0));
      expect(byId[bandParamId.freq(d.index)]).toBeCloseTo(FREQ.toNorm(d.defaultHz));
      expect(byId[bandParamId.on(d.index)]).toBe(d.defaultOn ? 1 : 0);
    }
    // Only once.
    expect(tick({ tSec: 2.1, params, isGesturing: () => false }).paramChanges).toBeUndefined();
  });
});
