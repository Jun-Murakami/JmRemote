// pluginType → view, and the Demo Mode instances assembled from the products.

import { describe, expect, it } from 'vitest';
import { GenericView } from '../../core';
import { productIcons } from '../../design';
import { validate } from '../../protocol/__tests__/protocolFixtures';
import {
  type InstanceSnapshotMessage,
  type InstancesListMessage,
  type ParamDescriptor,
  PROTOCOL_VERSION,
} from '../../protocol/types';
import { MixCompareView } from '../mixcompare/MixCompareView';
import { demoInstances, PRODUCTS, resolveProductView } from '../registry';
import { Synth80View } from '../synth80/Synth80View';
import { Synth80FxView } from '../synth80fx/Synth80FxView';
import { Synth81zView } from '../synth81z/Synth81zView';
import { TestToneView } from '../testtone/TestToneView';
import { TinyVuView } from '../tinyvu/TinyVuView';
import { ZeroCompView } from '../zerocomp/ZeroCompView';
import { ZeroEqView } from '../zeroeq/ZeroEqView';
import { ZeroGateView } from '../zerogate/ZeroGateView';
import { ZeroLimitView } from '../zerolimit/ZeroLimitView';
import { ZeroStripView } from '../zerostrip/ZeroStripView';

describe('resolveProductView', () => {
  it('returns the product view for a registered pluginType', () => {
    expect(resolveProductView('mixcompare')).toBe(MixCompareView);
    expect(resolveProductView('tinyvu')).toBe(TinyVuView);
    expect(resolveProductView('zerolimit')).toBe(ZeroLimitView);
    expect(resolveProductView('zerocomp')).toBe(ZeroCompView);
    expect(resolveProductView('zerogate')).toBe(ZeroGateView);
    expect(resolveProductView('zeroeq')).toBe(ZeroEqView);
    expect(resolveProductView('zerostrip')).toBe(ZeroStripView);
    expect(resolveProductView('testtone')).toBe(TestToneView);
    expect(resolveProductView('synth80fx')).toBe(Synth80FxView);
    expect(resolveProductView('synth80')).toBe(Synth80View);
    expect(resolveProductView('synth81z')).toBe(Synth81zView);
  });

  it('falls back to the generic view for anything else', () => {
    for (const pluginType of [
      'synth81Z',
      'ZeroLimit',
      'MixCompare', // pluginType is matched exactly
      '',
      null,
      undefined,
      'constructor', // not an Object.prototype lookup
      '__proto__',
      'toString',
    ]) {
      expect(resolveProductView(pluginType), String(pluginType)).toBe(GenericView);
    }
  });

  it('has one entry per pluginType', () => {
    const types = PRODUCTS.map((p) => p.pluginType);
    expect(new Set(types).size).toBe(types.length);
  });

  it('has an icon for every product in the plugin lists', () => {
    for (const { pluginType } of PRODUCTS) {
      expect(productIcons.get(pluginType), pluginType).toBeTruthy();
    }
  });
});

describe('demoInstances', () => {
  it('are one of every product, each opening its own view', () => {
    const views = demoInstances.map((d) => resolveProductView(d.info.pluginType));
    expect(views).toEqual(PRODUCTS.map((p) => p.View));
    expect(views).not.toContain(GenericView);
  });

  it('have distinct instance IDs and short IDs', () => {
    const ids = demoInstances.map((d) => d.info.instanceId);
    const shortIds = demoInstances.map((d) => d.info.instanceShortId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(shortIds).size).toBe(shortIds.length);
  });

  it('can be bypassed, all but the synths and the synth effect', () => {
    const bypassable = demoInstances.filter((d) => d.info.bypassed !== undefined);
    expect(bypassable.map((d) => d.info.pluginType).sort()).toEqual([
      'mixcompare',
      'testtone',
      'tinyvu',
      'zerocomp',
      'zeroeq',
      'zerogate',
      'zerolimit',
      'zerostrip',
    ]);
    for (const demo of demoInstances) {
      const param = demo.createSnapshot().params.find((p) => p.id === 'BYPASS');
      expect(param !== undefined, demo.info.pluginType).toBe(demo.info.bypassed !== undefined);
    }
  });

  it('read the same before and after while bypassed', () => {
    for (const demo of demoInstances) {
      const snapshot = demo.createSnapshot();
      const { levelFields } = snapshot.meterLayout;
      if (!levelFields.includes('inPeakL') || demo.info.bypassed === undefined) continue;
      const params = Object.fromEntries(
        snapshot.params.map((p) => [
          p.id,
          { ...(p as ParamDescriptor), value: p.id === 'BYPASS' ? 1 : p.value },
        ]),
      );
      for (let f = 1; f <= 60; f++) {
        const levels = demo.tick?.({ tSec: f / 30, params, isGesturing: () => false }).levels ?? [];
        const level = (name: string) => levels[levelFields.indexOf(name)];
        expect(Math.abs(level('outPeakL') - level('inPeakL')), demo.info.pluginType).toBeLessThan(
          1,
        );
        if (levelFields.includes('grDb')) expect(level('grDb')).toBe(0);
      }
    }
  });

  it('send what a hub would: valid instances.list and instance.snapshot messages', () => {
    const list: InstancesListMessage = {
      v: PROTOCOL_VERSION,
      type: 'instances.list',
      payload: { instances: demoInstances.map((d) => d.info) },
    };
    expect(validate('HubToClientMessage', list).errors).toBe('');
    for (const demo of demoInstances) {
      const snapshot = demo.createSnapshot();
      const msg: InstanceSnapshotMessage = {
        v: PROTOCOL_VERSION,
        type: 'instance.snapshot',
        payload: snapshot,
      };
      expect(validate('HubToClientMessage', msg).errors, demo.info.instanceId).toBe('');
      expect(snapshot.instanceId).toBe(demo.info.instanceId);
      expect(snapshot.instanceShortId).toBe(demo.info.instanceShortId);
      expect(snapshot.schemaHash).toBe(demo.info.schemaHash);
    }
  });
});
