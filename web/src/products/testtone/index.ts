import type { ProductDefinition } from '../types';
import { testToneDemo } from './demo';
import { TestToneView } from './TestToneView';

export const testToneProduct: ProductDefinition = {
  pluginType: 'testtone',
  View: TestToneView,
  demo: testToneDemo,
};
