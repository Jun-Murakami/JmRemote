import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { type ReactNode, useState } from 'react';
import {
  enumIndex,
  enumNorm,
  type ParamControl,
  type SliderMark,
  useActiveInstance,
  useParam,
  ZeroHorizontalSlider,
} from '../../core';
import { monoFontFamily } from '../../design';
import {
  ATTACK,
  ATTACK_MARKS,
  clampScHz,
  formatMs,
  formatScHz,
  KNEE,
  KNEE_MARKS,
  MODES,
  parseNumber,
  parseScHz,
  RELEASE,
  RELEASE_MARKS,
  SC_FREQ,
  SC_HPF_MARKS,
  SC_HPF_OFF_HZ,
  SC_LPF_MARKS,
  SC_LPF_OFF_HZ,
  SC_SLOPES,
} from './params';

// ZeroComp's horizontal controls (HorizontalParameter / ModeSelector / SidechainFilterControl):
// label, slider with marks, a value to tap and type, the unit. On a portrait phone each is a full
// row; in landscape they sit in the plugin's two columns. SliderRow, Segmented and ScFilterRow also
// make ZeroGate's rows (the side-chain filters are the same parameters in both plugins).

interface Range {
  fromNorm: (n: number) => number;
  toNorm: (v: number) => number;
}

const LABEL_WIDTH = 64;

function ValueInput({
  text,
  editText,
  disabled,
  ariaLabel,
  onCommit,
}: {
  text: string;
  /** What the field shows when it gets focus. */
  editText: string;
  disabled: boolean;
  ariaLabel: string;
  onCommit: (typed: string) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  return (
    <Box
      component="input"
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      disabled={disabled}
      value={editing ?? text}
      onFocus={(e: React.FocusEvent<HTMLInputElement>) => {
        setEditing(editText);
        e.currentTarget.select();
      }}
      onChange={(e: React.ChangeEvent<HTMLInputElement>) => setEditing(e.target.value)}
      onBlur={() => {
        if (editing !== null) onCommit(editing);
        setEditing(null);
      }}
      onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          setEditing(null);
          e.currentTarget.blur();
        }
      }}
      sx={{
        width: 52,
        height: 26,
        px: 0.5,
        fontFamily: monoFontFamily,
        fontSize: '0.8rem',
        textAlign: 'right',
        color: 'text.primary',
        bgcolor: 'rgba(0,0,0,0.25)',
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: '13px',
        outline: 'none',
        '&:focus': { borderColor: 'primary.main' },
        '&:disabled': { opacity: 0.5 },
      }}
    />
  );
}

function Row({
  label,
  labelWidth = LABEL_WIDTH,
  children,
}: {
  label: string;
  labelWidth?: number;
  children: ReactNode;
}) {
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minHeight: 44 }}>
      <Typography sx={{ width: labelWidth, flexShrink: 0, fontSize: '0.8rem', fontWeight: 600 }}>
        {label}
      </Typography>
      {children}
    </Box>
  );
}

/** One slider row (Knee / Attack / Release). */
export function SliderRow({
  label,
  labelWidth,
  control,
  range,
  marks,
  format,
  unit,
  fillFrom,
  negate = false,
}: {
  label: string;
  labelWidth?: number;
  control: ParamControl;
  range: Range;
  marks: readonly SliderMark[];
  format: (v: number) => string;
  unit: string;
  /** 'right' fills from the right end to the thumb (a range that counts down from 0). */
  fillFrom?: 'left' | 'right';
  /** The range is at or below zero: "6" is read as -6. */
  negate?: boolean;
}) {
  const { missing } = useActiveInstance();
  const disabled = missing || !control.param;
  const value = range.fromNorm(control.param?.value ?? 0);
  return (
    <Row label={label} labelWidth={labelWidth}>
      <Box sx={{ flex: 1, minWidth: 0, px: 0.5 }}>
        <ZeroHorizontalSlider
          position={control.param?.value ?? 0}
          marks={marks}
          fillFrom={fillFrom}
          disabled={disabled}
          ariaLabel={label}
          ariaValueText={`${format(value)} ${unit}`}
          onBegin={control.begin}
          onChange={control.set}
          onEnd={control.end}
        />
      </Box>
      <ValueInput
        text={format(value)}
        editText={format(value)}
        disabled={disabled}
        ariaLabel={`${label} value`}
        onCommit={(typed) => {
          const v = parseNumber(typed, negate);
          if (v !== null) control.commit(range.toNorm(v));
        }}
      />
      <Typography sx={{ width: 20, fontSize: '0.75rem', color: 'text.secondary' }}>
        {unit}
      </Typography>
    </Row>
  );
}

export function KneeRow() {
  return (
    <SliderRow
      label="Knee"
      control={useParam('KNEE_DB')}
      range={KNEE}
      marks={KNEE_MARKS}
      format={(v) => v.toFixed(1)}
      unit="dB"
    />
  );
}

export function AttackRow() {
  return (
    <SliderRow
      label="Attack"
      control={useParam('ATTACK_MS')}
      range={ATTACK}
      marks={ATTACK_MARKS}
      format={formatMs}
      unit="ms"
    />
  );
}

export function ReleaseRow() {
  return (
    <SliderRow
      label="Release"
      control={useParam('RELEASE_MS')}
      range={RELEASE}
      marks={RELEASE_MARKS}
      format={formatMs}
      unit="ms"
    />
  );
}

/** A small segmented choice (VCA / Opto / FET / Vari-Mu, Off / On, Metering / Waveform). */
export function Segmented({
  options,
  selected,
  disabled,
  ariaLabel,
  onSelect,
  grow = false,
  height = 28,
}: {
  options: readonly string[];
  selected: number;
  disabled: boolean;
  ariaLabel: string;
  onSelect: (index: number) => void;
  /** Stretch to the available width (the Mode row). */
  grow?: boolean;
  /** Without its 1 px border. */
  height?: number;
}) {
  return (
    <Box
      role="radiogroup"
      aria-label={ariaLabel}
      sx={{
        display: grow ? 'flex' : 'inline-flex',
        flex: grow ? 1 : undefined,
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: 1,
        overflow: 'hidden',
        opacity: disabled ? 0.5 : 1,
      }}
    >
      {options.map((label, i) => {
        const active = i === selected;
        return (
          <Box
            key={label}
            component="button"
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => {
              if (!active) onSelect(i);
            }}
            sx={{
              all: 'unset',
              flex: grow ? 1 : undefined,
              px: 1.25,
              height,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '0.78rem',
              fontWeight: active ? 600 : 400,
              cursor: 'pointer',
              touchAction: 'manipulation',
              bgcolor: active ? 'primary.main' : 'transparent',
              color: active ? 'background.paper' : 'text.secondary',
            }}
          >
            {label}
          </Box>
        );
      })}
    </Box>
  );
}

export function ModeRow() {
  const { missing } = useActiveInstance();
  const mode = useParam('MODE');
  const index = mode.param ? enumIndex(mode.param.value, MODES.length) : 0;
  return (
    <Row label="Mode">
      <Segmented
        options={MODES}
        selected={index}
        disabled={missing || !mode.param}
        ariaLabel="Mode"
        grow
        onSelect={(i) => mode.commit(enumNorm(i, MODES.length))}
      />
    </Row>
  );
}

/** SC HPF / SC LPF: slider, frequency ("OFF" at the end), slope picker (6..24 dB/oct). */
export function ScFilterRow({ kind, labelWidth }: { kind: 'hpf' | 'lpf'; labelWidth?: number }) {
  const { missing } = useActiveInstance();
  const freq = useParam(kind === 'hpf' ? 'SC_HPF_HZ' : 'SC_LPF_HZ');
  const other = useParam(kind === 'hpf' ? 'SC_LPF_HZ' : 'SC_HPF_HZ');
  const slope = useParam(kind === 'hpf' ? 'SC_HPF_SLOPE' : 'SC_LPF_SLOPE');
  const hz = SC_FREQ.fromNorm(freq.param?.value ?? (kind === 'hpf' ? 0 : 1));
  const otherHz = SC_FREQ.fromNorm(other.param?.value ?? (kind === 'hpf' ? 1 : 0));
  const off = kind === 'hpf' ? hz <= SC_HPF_OFF_HZ + 1e-6 : hz >= SC_LPF_OFF_HZ - 1e-3;
  const disabled = missing || !freq.param;
  const slopeIndex = slope.param ? enumIndex(slope.param.value, SC_SLOPES.length) : 1;
  const label = kind === 'hpf' ? 'SC HPF' : 'SC LPF';
  const setHz = (v: number) => SC_FREQ.toNorm(clampScHz(kind, v, otherHz));
  return (
    <Row label={label} labelWidth={labelWidth}>
      <Box sx={{ flex: 1, minWidth: 0, px: 0.5, opacity: off ? 0.7 : 1 }}>
        <ZeroHorizontalSlider
          position={freq.param?.value ?? 0}
          marks={kind === 'hpf' ? SC_HPF_MARKS : SC_LPF_MARKS}
          disabled={disabled}
          ariaLabel={label}
          ariaValueText={off ? 'Off' : `${formatScHz(hz, false)} Hz`}
          onBegin={freq.begin}
          onChange={(pos) => freq.set(setHz(SC_FREQ.fromNorm(pos)))}
          onEnd={freq.end}
        />
      </Box>
      <ValueInput
        text={formatScHz(hz, off)}
        editText={off ? 'OFF' : formatScHz(hz, false)}
        disabled={disabled}
        ariaLabel={`${label} frequency`}
        onCommit={(typed) => {
          const v = parseScHz(typed, kind);
          if (v !== null) freq.commit(setHz(v));
        }}
      />
      <Box
        component="select"
        aria-label={`${label} slope (dB/oct)`}
        disabled={disabled || off || !slope.param}
        value={slopeIndex}
        onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
          slope.commit(enumNorm(Number(e.target.value), SC_SLOPES.length))
        }
        sx={{
          width: 44,
          height: 26,
          fontFamily: 'inherit',
          fontSize: '0.75rem',
          color: 'text.primary',
          bgcolor: 'transparent',
          border: '1px solid',
          borderColor: 'divider',
          borderRadius: 1,
          '&:disabled': { opacity: 0.4 },
        }}
      >
        {SC_SLOPES.map((db, i) => (
          <option key={db} value={i}>
            {db}
          </option>
        ))}
      </Box>
    </Row>
  );
}
