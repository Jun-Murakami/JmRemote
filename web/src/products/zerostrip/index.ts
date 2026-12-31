import type { ProductDefinition } from '../types';
import { zeroStripDemo } from './demo';
import { ZeroStripView } from './ZeroStripView';

export const zeroStripProduct: ProductDefinition = {
  pluginType: 'zerostrip',
  View: ZeroStripView,
  demo: zeroStripDemo,
};
