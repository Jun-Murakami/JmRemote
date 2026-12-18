import type { ProductDefinition } from '../types';
import { zeroLimitDemo } from './demo';
import { ZeroLimitView } from './ZeroLimitView';

export const zeroLimitProduct: ProductDefinition = {
  pluginType: 'zerolimit',
  View: ZeroLimitView,
  demo: zeroLimitDemo,
};
