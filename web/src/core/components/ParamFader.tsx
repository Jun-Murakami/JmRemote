import { useActiveInstance, useParam } from '../hooks';
import { TouchFader } from './TouchFader';

interface ParamFaderProps {
  paramId: string;
  /** Defaults to the parameter's name. */
  label?: string;
  accentColor?: string;
  disabled?: boolean;
}

/**
 * A TouchFader bound to one parameter of the open instance (begin / set / end through the core
 * gesture path). Shows the plugin's displayText; renders nothing until the snapshot has the
 * parameter; locks while the instance is missing.
 */
export function ParamFader({ paramId, label, accentColor, disabled = false }: ParamFaderProps) {
  const { param, begin, set, end } = useParam(paramId);
  const { missing } = useActiveInstance();
  if (!param) return null;
  return (
    <TouchFader
      label={label ?? param.name}
      value={param.value}
      defaultNorm={param.defaultNorm}
      displayText={param.displayText}
      disabled={disabled || missing}
      accentColor={accentColor}
      onBegin={begin}
      onChange={set}
      onEnd={end}
    />
  );
}
