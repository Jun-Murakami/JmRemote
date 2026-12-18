// Public surface of the product-independent core for src/products/ (product views, their demos
// and the registry). Products import from here only: hooks and components, never the store or the
// WebSocket (enforced by biome.json).

export { ControlScreen } from './components/ControlScreen';
export { LevelMeterCanvas, type MeterBar } from './components/LevelMeterCanvas';
export { ParamFader } from './components/ParamFader';
export { insetSurface, insetTrackBorder } from './components/surfaces';
export { TouchFader } from './components/TouchFader';
export { formatGenericDisplayText, genericDemoInstance } from './demo/genericDemo';
export type { DemoInstance, DemoTickInput, DemoTickOutput } from './demo/types';
export {
  type ActiveInstance,
  type ParamControl,
  useActiveInstance,
  useConnectionPhase,
  useInstanceState,
  useInvokeCommand,
  useParam,
  useParamIds,
} from './hooks';
export { type InstanceLabel, instanceLabel } from './instanceLabel';
export { enumIndex, enumNorm, isOn } from './params';
export { GenericView } from './views/GenericView';
