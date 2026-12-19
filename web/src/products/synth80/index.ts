import type { ProductDefinition } from '../types';
import { synth80Demo } from './demo';
import { Synth80View } from './Synth80View';

export const synth80Product: ProductDefinition = {
  pluginType: 'synth80',
  View: Synth80View,
  demo: synth80Demo,
};
