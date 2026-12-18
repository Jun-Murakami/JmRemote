import type { ProductDefinition } from '../types';
import { zeroEqDemo } from './demo';
import { ZeroEqView } from './ZeroEqView';

export const zeroEqProduct: ProductDefinition = {
  pluginType: 'zeroeq',
  View: ZeroEqView,
  demo: zeroEqDemo,
};
