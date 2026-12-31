// pluginType → product view. Instances of a pluginType without an entry get the generic fallback
// view built from their parameter descriptors (ADR-09). To add a product: create
// src/products/<pluginType>/ with its view and demo and list it here.

import type { ComponentType } from 'react';
import { type DemoInstance, GenericView } from '../core';
import { mixCompareProduct } from './mixcompare';
import { synth80Product } from './synth80';
import { synth80FxProduct } from './synth80fx';
import { synth81zProduct } from './synth81z';
import { testToneProduct } from './testtone';
import { tinyVuProduct } from './tinyvu';
import type { ProductDefinition } from './types';
import { zeroCompProduct } from './zerocomp';
import { zeroEqProduct } from './zeroeq';
import { zeroGateProduct } from './zerogate';
import { zeroLimitProduct } from './zerolimit';
import { zeroStripProduct } from './zerostrip';

export const PRODUCTS: readonly ProductDefinition[] = [
  mixCompareProduct,
  tinyVuProduct,
  zeroLimitProduct,
  zeroCompProduct,
  zeroGateProduct,
  zeroEqProduct,
  zeroStripProduct,
  testToneProduct,
  synth80FxProduct,
  synth80Product,
  synth81zProduct,
];

const viewsByPluginType: ReadonlyMap<string, ComponentType> = new Map(
  PRODUCTS.map((p) => [p.pluginType, p.View]),
);

/** The view for an instance of `pluginType`: its product view, or the generic fallback. */
export function resolveProductView(pluginType: string | null | undefined): ComponentType {
  return (pluginType ? viewsByPluginType.get(pluginType) : undefined) ?? GenericView;
}

/** Demo Mode: one simulated instance of every product. */
export const demoInstances: readonly DemoInstance[] = PRODUCTS.map((p) => p.demo);
