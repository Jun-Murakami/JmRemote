import Box from '@mui/material/Box';
import type { ParamControl } from '../../core';
import type { Synth80FxEffectType, Synth80FxKnob } from '../../protocol/types';
import { LcdKnob } from './LcdKnob';
import { LCD_INK_FAINT } from './lcd';
import { formatKnob, formatKnobNumber, parseKnob, snapKnob, visibleKnobs } from './meta';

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
  compact,
  disabled,
}: {
  knob: Synth80FxKnob;
  control: ParamControl;
  size: number;
  compact: boolean;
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
      compact={compact}
      valueText={formatKnob(knob, v)}
      entryText={formatKnobNumber(knob, v)}
      unit={knob.unit}
      signed={knob.enumOptions !== undefined || (knob.min ?? 0) < 0}
      parseValue={(t) => parseKnob(knob, t)}
      disabled={disabled || control.param === undefined}
      onBegin={control.begin}
      onChange={(p) => control.set(snapKnob(knob, p))}
      onEnd={control.end}
    />
  );
}

/** Every slot has eight parameters: the page always keeps room for eight knobs. */
const MAX_KNOBS = 8;

/** Narrowest cell for one row of eight (the plugin's row, with its 10 px labels). */
const COMPACT_CELL_MIN_W = 60;

/** Columns for the knob grid: 8, 4 or 2 (eight knobs fill whole rows), never from the knob count. */
export function knobColumns(width: number): number {
  if (width >= MAX_KNOBS * COMPACT_CELL_MIN_W) return 8;
  if (width >= 4 * CELL_MIN_W) return 4;
  return 2;
}

/** An empty cell exactly as tall as a knob (keeps the page from jumping between effects). */
function KnobPlaceholder({ size, compact }: { size: number; compact: boolean }) {
  return (
    <Box aria-hidden="true" sx={{ visibility: 'hidden', pointerEvents: 'none' }}>
      <LcdKnob
        label={'\u00a0\n\u00a0'}
        position={0}
        defaultPosition={0}
        size={size}
        compact={compact}
        valueText=""
        disabled
        onBegin={() => {}}
        onChange={() => {}}
        onEnd={() => {}}
      />
    </Box>
  );
}

export function SlotEditor({ slot, type, bypassed, params, width, disabled }: SlotEditorProps) {
  const off = !type || type.id === 0;
  const knobs = off ? [] : visibleKnobs(type, (offset) => params[offset]?.param?.value ?? 0);
  // The grid does not depend on the effect: the same columns, knob size and room for eight knobs
  // for every slot (an empty one included), so changing effects never moves the layout.
  const columns = knobColumns(width);
  const cellW = width > 0 ? width / columns : CELL_MIN_W;
  const knobSize = Math.round(Math.min(62, Math.max(40, cellW - 34)));
  const compact = cellW < CELL_MIN_W;
  const shown = knobs.filter((k) => params[k.paramOffset] !== undefined);
  const placeholders = Math.max(0, MAX_KNOBS - shown.length);
  return (
    <Box sx={{ position: 'relative' }}>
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
        {shown.map((k) => (
          <KnobCell
            key={`${k.paramOffset}-${k.label}`}
            knob={k}
            control={params[k.paramOffset] as ParamControl}
            size={knobSize}
            compact={compact}
            disabled={disabled}
          />
        ))}
        {Array.from({ length: placeholders }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: identical empty cells
          <KnobPlaceholder key={`empty-${i}`} size={knobSize} compact={compact} />
        ))}
      </Box>
      {off && (
        <Box
          sx={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: LCD_INK_FAINT,
            fontSize: '0.8rem',
            fontStyle: 'italic',
          }}
        >
          — slot {slot + 1}: Off —
        </Box>
      )}
    </Box>
  );
}
