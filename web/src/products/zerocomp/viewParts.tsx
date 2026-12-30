import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import {
  enumIndex,
  enumNorm,
  type FaderMark,
  isOn,
  type ParamControl,
  useActiveInstance,
  useParam,
  ZERO_FADER_RAIL_TOP,
  ZERO_METER_BARS_TOP,
  ZERO_METERING_MODES,
  ZeroVerticalFader,
} from '../../core';
import { Segmented } from './ControlRows';
import { FADER_COLUMN } from './portraitRows';

// The parts of ZeroComp's view that do not know its parameters: the titled fader, the caption over
// a drawing, the Side-Chain / Display bar and the sizes. ZeroGate, whose window has the same layout
// (and the same names for those parameters), uses them too.

/** The title row over a fader: its rail then lines up with the meters' bars. */
const TITLE_H = ZERO_METER_BARS_TOP - ZERO_FADER_RAIL_TOP;

export function useSize<T extends HTMLElement>(): [
  React.RefObject<T | null>,
  { w: number; h: number },
] {
  const ref = useRef<T | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  // One justified effect: observes the element's size (external system).
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (!r) return;
      const next = { w: Math.floor(r.width), h: Math.floor(r.height) };
      setSize((prev) => (prev.w !== next.w || prev.h !== next.h ? next : prev));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

export function useViewportHeight(): number {
  const [h, setH] = useState(() => window.innerHeight);
  // One justified effect: follows the screen height (window resize / rotation, external).
  useEffect(() => {
    const update = () => setH(window.innerHeight);
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return h;
}

export function Caption({ children, height }: { children: ReactNode; height: number }) {
  return (
    <Box
      sx={{
        height,
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'center',
        pb: '3px',
      }}
    >
      <Typography sx={{ fontSize: '9px', lineHeight: 1, fontWeight: 500, color: 'text.secondary' }}>
        {children}
      </Typography>
    </Box>
  );
}

/** A vertical fader with its title (THRESHOLD / RATIO / OUTPUT). */
export function Fader({
  title,
  control,
  marks,
  inverted = false,
  defaultPosition,
  valueText,
  parseValue,
  height,
}: {
  title: string;
  control: ParamControl;
  marks: readonly FaderMark[];
  /** RATIO is drawn upside down (1:1 at the top), as in the plugin. */
  inverted?: boolean;
  defaultPosition: number;
  valueText: string;
  parseValue: (text: string) => number | null;
  height: number;
}) {
  const { missing } = useActiveInstance();
  const norm = control.param?.value ?? 0;
  const toNorm = (pos: number) => (inverted ? 1 - pos : pos);
  return (
    <Box
      sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: FADER_COLUMN }}
    >
      <Box sx={{ height: TITLE_H, display: 'flex', alignItems: 'flex-start' }}>
        <Typography
          sx={{ fontSize: '0.75rem', fontWeight: 600, color: 'primary.main', lineHeight: 1 }}
        >
          {title}
        </Typography>
      </Box>
      <ZeroVerticalFader
        ariaLabel={title}
        position={inverted ? 1 - norm : norm}
        defaultPosition={defaultPosition}
        marks={marks}
        valueText={valueText}
        parseValue={parseValue}
        height={height}
        disabled={missing || control.param === undefined}
        onBegin={control.begin}
        onChange={(pos) => control.set(toNorm(pos))}
        onEnd={control.end}
      />
    </Box>
  );
}

/** Side-Chain Off / On and Display Mode Metering / Waveform. */
export function TopBar() {
  const { missing } = useActiveInstance();
  const sidechain = useParam('SIDECHAIN');
  const display = useParam('DISPLAY_MODE');
  const metering = useParam('METERING_MODE');
  const scOn = isOn(sidechain.param?.value ?? 0);
  const waveform = display.param ? enumIndex(display.param.value, 2) === 1 : false;
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 1,
        flexWrap: 'wrap',
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
        <Typography sx={{ fontSize: '0.78rem', fontWeight: 600 }}>Side-Chain</Typography>
        <Segmented
          options={['Off', 'On']}
          selected={scOn ? 1 : 0}
          disabled={missing || !sidechain.param}
          ariaLabel="Side-Chain"
          onSelect={(i) => sidechain.commit(i)}
        />
      </Box>
      <Segmented
        options={['Metering', 'Waveform']}
        selected={waveform ? 1 : 0}
        disabled={missing || !display.param}
        ariaLabel="Display"
        onSelect={(i) => {
          display.commit(enumNorm(i, 2));
          // As the plugin: Waveform keeps the meters on Peak (the thin OUT bar shows peaks).
          if (i === 1) metering.commit(enumNorm(0, ZERO_METERING_MODES.length));
        }}
      />
    </Box>
  );
}
