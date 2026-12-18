import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import { type ParamControl, ZeroHorizontalSlider } from '../../core';
import { monoFontFamily } from '../../design';
import { type Preset, presetEpsilon } from './params';

// TestTone's PresetSliderCombo for the phone: label and value box (with the unit outside it) on
// the first line, the slider under them, and the preset buttons at the bottom. A tap on the
// slider moves the value there; the value box takes typed values; a preset jumps to its value.

export interface PresetSliderProps {
  label: string;
  control: ParamControl;
  unit: string;
  min: number;
  max: number;
  /** Real value ↔ normalized value of the plugin parameter. */
  toNorm: (v: number) => number;
  fromNorm: (n: number) => number;
  format: (v: number) => string;
  parse: (s: string) => number | null;
  presets: readonly Preset[];
  disabled?: boolean;
}

export function PresetSlider({
  label,
  control,
  unit,
  min,
  max,
  toNorm,
  fromNorm,
  format,
  parse,
  presets,
  disabled = false,
}: PresetSliderProps) {
  const norm = control.param?.value ?? 0;
  const value = fromNorm(norm);
  const [editing, setEditing] = useState<string | null>(null);
  const eps = presetEpsilon(min, max);
  const off = disabled || control.param === undefined;

  const commitTyped = () => {
    if (editing === null) return;
    const v = parse(editing);
    setEditing(null);
    if (v !== null && Number.isFinite(v)) control.commit(toNorm(v));
  };

  return (
    <Box sx={{ opacity: off ? 0.45 : 1, pointerEvents: off ? 'none' : 'auto' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, px: '6px' }}>
        <Typography
          sx={{ flex: 1, fontSize: '0.85rem', fontWeight: 600, letterSpacing: 0.5, lineHeight: 1 }}
        >
          {label}
        </Typography>
        <Box
          component="input"
          type="text"
          inputMode="decimal"
          aria-label={`${label} value`}
          value={editing ?? format(value)}
          disabled={off}
          onFocus={(e: React.FocusEvent<HTMLInputElement>) => {
            setEditing(format(value));
            e.currentTarget.select();
          }}
          onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEditing(e.target.value)}
          onBlur={commitTyped}
          onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') {
              setEditing(null);
              e.currentTarget.blur();
            }
          }}
          sx={{
            width: 84,
            height: 28,
            boxSizing: 'border-box',
            px: '8px',
            fontFamily: monoFontFamily,
            fontSize: '13px',
            textAlign: 'right',
            color: 'text.primary',
            bgcolor: '#252525',
            border: '1px solid #404040',
            borderRadius: 1,
            outline: 'none',
            '&:focus': { borderColor: 'primary.main' },
          }}
        />
        <Typography sx={{ width: 22, fontSize: '12px', color: 'text.secondary' }}>
          {unit}
        </Typography>
      </Box>
      <ZeroHorizontalSlider
        position={norm}
        disabled={off}
        ariaLabel={label}
        ariaValueText={`${format(value)} ${unit}`}
        onBegin={control.begin}
        onChange={control.set}
        onEnd={control.end}
      />
      <Box sx={{ display: 'flex', gap: 0.5, px: '6px' }}>
        {presets.map((p) => {
          const active = Math.abs(value - p.value) <= eps;
          return (
            <ButtonBase
              key={p.label}
              aria-label={`${label} ${p.label}${unit ? ` ${unit}` : ''}`}
              aria-pressed={active}
              onClick={() => control.commit(toNorm(p.value))}
              sx={{
                flex: 1,
                minWidth: 0,
                height: 30,
                borderRadius: 0.75,
                border: '1px solid',
                borderColor: active ? 'primary.main' : 'divider',
                bgcolor: active ? 'primary.main' : 'transparent',
                color: active ? 'background.paper' : 'text.secondary',
                fontFamily: monoFontFamily,
                fontSize: '11px',
                fontWeight: active ? 600 : 400,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                touchAction: 'manipulation',
              }}
            >
              {p.label}
            </ButtonBase>
          );
        })}
      </Box>
    </Box>
  );
}
