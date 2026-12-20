// The panel's bottom row (Synth-80 and Synth81Z, which share the effect rack): the LCD with the
// effect chain, the selected slot's knobs, EFFECT LOCK and PATCH VOLUME, the product's settings at
// its right end, and the white VOLUME fader with the meter beside it.
import Box from '@mui/material/Box';
import type { ReactNode } from 'react';
import { useActiveInstance } from '../../../core';
import { EffectChain } from '../../synth80fx/EffectChain';
import { lcdPanelSx } from '../../synth80fx/lcd';
import { findType } from '../../synth80fx/meta';
import {
  ChainBypass,
  isOn,
  LCD_DIVIDER,
  type MasterRange,
  MasterVolume,
  PatchVolume,
  useFxRack,
} from '../../synth80fx/rack';
import { SlotEditor } from '../../synth80fx/SlotEditor';
import { EffectLock } from './lcdParts';
import { useWidth } from './ScaledPanel';

export function EffectLcdRow({
  settings,
  height = 230,
  masterRange,
}: {
  /** The LCD's right end (Synth-80: OVERSAMPLING / POLYPHONY; Synth81Z: MASTER TUNE / POLYPHONY). */
  settings: ReactNode;
  height?: number;
  /** VOLUME's dB range (Synth-80's by default). */
  masterRange?: MasterRange;
}) {
  const { missing } = useActiveInstance();
  const { types, slots, chain, selected, setSelected, toggleBypass, selectType, move } =
    useFxRack();
  const [measure, editorWidth] = useWidth();
  const sel = slots[selected];
  return (
    <Box sx={{ display: 'flex', gap: 2, alignItems: 'stretch', minHeight: height }}>
      <Box sx={{ flex: 1, minWidth: 0, display: 'flex', gap: 1.5, p: 1, ...lcdPanelSx }}>
        <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 1 }}>
          <Box sx={{ display: 'flex', alignItems: 'center' }}>
            <ChainBypass disabled={missing} />
          </Box>
          <EffectChain
            slots={chain}
            types={types}
            selected={selected}
            disabled={missing}
            onSelect={setSelected}
            onToggleBypass={toggleBypass}
            onSelectType={selectType}
            onMove={move}
          />
          <Box sx={{ height: '1px', bgcolor: LCD_DIVIDER, mx: -1 }} />
          <Box ref={measure} sx={{ flex: 1, minWidth: 0 }}>
            {sel && (
              <SlotEditor
                slot={selected}
                type={findType(types, chain[selected].typeId)}
                bypassed={isOn(sel.bypass)}
                params={sel.params}
                width={editorWidth}
                disabled={missing}
              />
            )}
          </Box>
        </Box>
        <Box
          sx={{
            flexShrink: 0,
            width: 128,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 2,
            borderLeft: `1px dashed ${LCD_DIVIDER}`,
            pl: 1,
          }}
        >
          <EffectLock disabled={missing} />
          <PatchVolume disabled={missing} />
        </Box>
        <Box
          sx={{
            flexShrink: 0,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            gap: 2,
            borderLeft: `1px dashed ${LCD_DIVIDER}`,
            pl: 1.5,
            pr: 0.5,
          }}
        >
          {settings}
        </Box>
      </Box>
      <Box sx={{ flexShrink: 0 }}>
        <MasterVolume disabled={missing} height={150} range={masterRange} />
      </Box>
    </Box>
  );
}
