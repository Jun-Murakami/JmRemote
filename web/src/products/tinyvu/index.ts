import type { ProductDefinition } from '../types';
import { tinyVuDemo } from './demo';
import { TinyVuView } from './TinyVuView';

export const tinyVuProduct: ProductDefinition = {
  pluginType: 'tinyvu',
  View: TinyVuView,
  demo: tinyVuDemo,
};
