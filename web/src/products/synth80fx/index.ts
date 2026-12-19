import type { ProductDefinition } from '../types';
import { synth80FxDemo } from './demo';
import { Synth80FxView } from './Synth80FxView';

export const synth80FxProduct: ProductDefinition = {
  pluginType: 'synth80fx',
  View: Synth80FxView,
  demo: synth80FxDemo,
};
