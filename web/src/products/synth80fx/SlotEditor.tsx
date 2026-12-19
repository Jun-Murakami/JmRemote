import Box from '@mui/material/Box';
import type { ParamControl } from '../../core';
import type { Synth80FxEffectType, Synth80FxKnob } from '../../protocol/types';
import { LcdKnob } from './LcdKnob';
import { LCD_INK_FAINT } from './lcd';
import { formatKnob, parseKnob, snapKnob, visibleKnobs } from './meta';

// The selected slot's edit page on the LCD: its knobs on a grid that fills the width (as many
// columns as fit, the knobs growing with the cell), like the plugin's row of effect knobs. An
// empty slot shows the plugin's "— slot n: Off —".

const CELL_MIN_W = 80;

export interface SlotEditorProps {
  slot: number;
  type: Synth80FxEffectType | undefined;
  bypassed: boolean;
  /** The slot's eight generic parameters, by offset. */
  params: readonly ParamControl[];
  width: number;
  disabled: boolean;
}

function KnobCell({
  knob,
  control,
  size,
  disabled,
}: {
  knob: Synth80FxKnob;
  control: ParamControl;
  size: number;
  disabled: boolean;
}) {
  const v = control.param?.value ?? 0;
  return (
    <LcdKnob
      label={knob.label}
      position={v}
      defaultPosition={knob.defaultValue ?? 0}
      bipolar={knob.bipolarCenter !== undefined}
      size={size}
      valueText={formatKnob(knob, v)}
      parseValue={(t) => parseKnob(knob, t.replace(knob.unit ?? '\u0000', ''))}
      disabled={disabled || control.param === undefined}
      onBegin={control.begin}
      onChange={(p) => control.set(snapKnob(knob, p))}
      onEnd={control.end}
    />
  );
}

export function SlotEditor({ slot, type, bypassed, params, width, disabled }: SlotEditorProps) {
  const knobs = visibleKnobs(type, (offset) => params[offset]?.param?.value ?? 0);
  const off = !type || type.id === 0;
  if (off) {
    return (
      <Box
        sx={{
          textAlign: 'center',
          py: 4,
          color: LCD_INK_FAINT,
          fontSize: '0.8rem',
          fontStyle: 'italic',
        }}
      >
        — slot {slot + 1}: Off —
      </Box>
    );
  }
  const columns = Math.max(2, Math.min(knobs.length || 1, Math.floor(width / CELL_MIN_W) || 1));
  const cellW = width > 0 ? width / columns : CELL_MIN_W;
  const knobSize = Math.round(Math.min(62, Math.max(40, cellW - 34)));
  return (
    <Box
      sx={{
        display: 'grid',
        gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
        rowGap: 1.25,
        columnGap: 0.5,
        // A bypassed slot's page stays readable but quieter (the plugin fades its tab).
        opacity: bypassed ? 0.6 : 1,
      }}
    >
      {knobs.map((k) => {
        const control = params[k.paramOffset];
        if (!control) return null;
        return (
          <KnobCell
            key={`${k.paramOffset}-${k.label}`}
            knob={k}
            control={control}
            size={knobSize}
            disabled={disabled}
          />
        );
      })}
    </Box>
  );
}
