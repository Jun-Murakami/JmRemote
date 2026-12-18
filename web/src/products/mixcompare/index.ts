import type { ProductDefinition } from '../types';
import { mixCompareDemo } from './demo';
import { MixCompareView } from './MixCompareView';

export const mixCompareProduct: ProductDefinition = {
  pluginType: 'mixcompare',
  View: MixCompareView,
  demo: mixCompareDemo,
};
