import type { ProductDefinition } from '../types';
import { zeroGateDemo } from './demo';
import { ZeroGateView } from './ZeroGateView';

export const zeroGateProduct: ProductDefinition = {
  pluginType: 'zerogate',
  View: ZeroGateView,
  demo: zeroGateDemo,
};
