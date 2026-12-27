// The bypass every effect has (parameter BYPASS), for its simulated instance.

import type { ParamDescriptor } from '../../protocol/types';
import { BYPASS_PARAM_ID, isOn } from '../params';

export const demoBypassParam = (): ParamDescriptor => ({
  id: BYPASS_PARAM_ID,
  name: 'Bypass',
  kind: 'bool',
  defaultNorm: 0,
  value: 0,
  displayText: 'Off',
});

/** True while the simulated plugin is bypassed (its input comes out unchanged). */
export function isDemoBypassed(params: Readonly<Record<string, ParamDescriptor>>): boolean {
  return isOn(params[BYPASS_PARAM_ID]?.value ?? 0);
}
