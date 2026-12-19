import type { ProductDefinition } from '../types';
import { synth81zDemo } from './demo';
import { Synth81zView } from './Synth81zView';

export const synth81zProduct: ProductDefinition = {
  pluginType: 'synth81z',
  View: Synth81zView,
  demo: synth81zDemo,
};
