// Public surface of the product-independent core for src/products/ (product views, their demos
// and the registry). Products import from here only: hooks and components, never the store or the
// WebSocket (enforced by biome.json).

export { ControlScreen } from './components/ControlScreen';
export { LevelMeterCanvas, type MeterBar } from './components/LevelMeterCanvas';
export { ParamFader } from './components/ParamFader';
export { insetSurface, insetTrackBorder } from './components/surfaces';
export { TouchFader } from './components/TouchFader';
export {
  closeValueEntry,
  focusValueEntry,
  openValueEntry,
  useLongPress,
  type ValueEntryMode,
  type ValueEntrySpec,
} from './components/ValueEntryBox';
export { formatGenericDisplayText, genericDemoInstance } from './demo/genericDemo';
export type { DemoInstance, DemoTickInput, DemoTickOutput } from './demo/types';
export {
  type ActiveInstance,
  type ParamAccess,
  type ParamControl,
  subscribeParamChanges,
  useActiveInstance,
  useConnectionPhase,
  useInstanceState,
  useInstanceStateValue,
  useInvokeCommand,
  useLevelFieldIndex,
  useParam,
  useParamAccess,
  useParamIds,
  useParamSelect,
  useRequestCommand,
} from './hooks';
export { type InstanceLabel, instanceLabel } from './instanceLabel';
export { enumIndex, enumNorm, isOn } from './params';
export type { CommandOutcome } from './store/remoteStore';
export { parseEntryNumber, readoutNumber } from './valueEntry';
export { GenericView } from './views/GenericView';
// Zero series controls (faders, sliders, meters) shared by every product view.
export { formatMeterDb, gainToDb, type MeterScale, meterUnit } from './zero/meterScale';
export {
  type LevelFrame,
  latestSpectrum,
  subscribeLevelFrames,
  subscribeMeterFrames,
} from './zero/meterTicker';
export {
  type MeterReader,
  useMeterHold,
  useMeterHoldText,
  useMeterValue,
} from './zero/useMeterHold';
export { appendFrameSlices, type WaveformFields, WaveformRing } from './zero/waveformRing';
export { GR_METER_MAX_DB, grUnit, ZeroGainReductionBar } from './zero/ZeroGainReductionBar';
export { type SliderMark, ZeroHorizontalSlider } from './zero/ZeroHorizontalSlider';
export {
  ZERO_METER_FOOTER,
  ZERO_METER_HEADER,
  ZERO_METERING_MODES,
  ZERO_THIN_BAR,
  ZeroIoMeterBlock,
  type ZeroIoReaders,
  ZeroThinGrOut,
  zeroIoReaders,
  zeroWaveformFields,
} from './zero/ZeroIoMeters';
export {
  ZERO_KNOB_SUFFIX_CLASS,
  ZERO_KNOB_VALUE_BOX_H,
  ZeroKnob,
  type ZeroKnobProps,
} from './zero/ZeroKnob';
export { type MeterBarColors, ZeroMeterBar } from './zero/ZeroMeterBar';
export { ZeroMeterScale } from './zero/ZeroMeterScale';
export { type FaderMark, ZeroVerticalFader } from './zero/ZeroVerticalFader';
export { WAVEFORM_SCALE, ZeroWaveformView } from './zero/ZeroWaveformView';
