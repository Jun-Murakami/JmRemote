import type { ComponentType } from 'react';
import type { DemoInstance } from '../core';

/** One product with a dedicated phone view (ADR-09). */
export interface ProductDefinition {
  /** `PublicInstanceInfo.pluginType` of the plugin this view is for. */
  pluginType: string;
  /** Rendered while an instance of this type is open; uses only src/core hooks and components. */
  View: ComponentType;
  /** Simulated instance for Demo Mode, which lists one of every product. */
  demo: DemoInstance;
}
