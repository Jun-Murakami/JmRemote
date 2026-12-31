// Public surface of the product-independent core for src/products/ (product views, their demos
// and the registry). Products import from here only: hooks and components, never the store or the
// WebSocket (enforced by biome.json).

export { ControlScreen } from './components/ControlScreen';
export { LevelMeterCanvas, type MeterBar } from './components/LevelMeterCanvas';
export { PageSlide } from './components/PageSlide';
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
export { demoBypassParam, isDemoBypassed } from './demo/bypass';
export type { DemoInstance, DemoTickInput, DemoTickOutput } from './demo/types';
export {
  type ActiveInstance,
  type ParamAccess,
  type ParamControl,
  subscribeParamChanges,
  useActiveInstance,
  useInstanceState,
  useInstanceStateValue,
  useInvokeCommand,
  useLevelFieldIndex,
  useParam,
  useParamAccess,
  useParamIds,
  useParamSelect,
  useRequestCommand,
  useStartInPresets,
} from './hooks';
export { type InstanceLabel, instanceLabel } from './instanceLabel';
export { InstancePart, type InstancePartScope, useSpectrumReader } from './instancePart';
export { enumIndex, enumNorm, isOn } from './params';
export type { CommandOutcome } from './store/remoteStore';
export { parseEntryNumber, readoutNumber } from './valueEntry';
export { GenericView } from './views/GenericView';
// Zero series controls (faders, sliders, meters) shared by every product view.
export { formatMeterDb, gainToDb, type MeterScale, meterUnit } from './zero/meterScale';
export {
  type LevelFrame,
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
  ZERO_METER_BARS_TOP,
  ZERO_METERING_MODES,
  ZERO_THIN_BAR,
  ZeroIoMeterBlock,
  type ZeroIoReaders,
  type ZeroMeterRange,
  ZeroThinGrOut,
  zeroIoReaders,
  zeroWaveformFields,
} from './zero/ZeroIoMeters';
export {
  ZERO_KNOB_SUFFIX_CLASS,
  ZERO_KNOB_VALUE_BOX_H,
  ZERO_KNOB_VALUE_GAP,
  ZeroKnob,
  type ZeroKnobProps,
} from './zero/ZeroKnob';
export { type MeterBarColors, ZeroMeterBar } from './zero/ZeroMeterBar';
export { ZeroMeterScale } from './zero/ZeroMeterScale';
export { type FaderMark, ZERO_FADER_RAIL_TOP, ZeroVerticalFader } from './zero/ZeroVerticalFader';
export { WAVEFORM_SCALE, ZeroWaveformView } from './zero/ZeroWaveformView';
