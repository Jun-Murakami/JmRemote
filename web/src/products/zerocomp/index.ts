import type { ProductDefinition } from '../types';
import { zeroCompDemo } from './demo';
import { ZeroCompView } from './ZeroCompView';

export const zeroCompProduct: ProductDefinition = {
  pluginType: 'zerocomp',
  View: ZeroCompView,
  demo: zeroCompDemo,
};
