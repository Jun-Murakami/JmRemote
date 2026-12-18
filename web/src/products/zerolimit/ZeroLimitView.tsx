import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import { useEffect, useRef, useState } from 'react';
import {
  ControlScreen,
  isOn,
  type ParamControl,
  useActiveInstance,
  useParam,
  ZeroVerticalFader,
} from '../../core';
import { ControlsPanel } from './ControlsPanel';
import { METER_FOOTER, METER_HEADER, MeterCenter } from './MeterCenter';
import {
  formatGainDb,
  GAIN_MARKS,
  gainDbFromNorm,
  gainNormFromDb,
  linkedOutputDb,
  linkedThresholdDb,
  parseGainDb,
} from './params';

// ZeroLimit on the phone: the plugin window (App.tsx) almost as is. THRESHOLD fader on the left,
// OUTPUT fader on the right, the meters (or the waveform) between them with ‹ Link › above, then
// the bordered box with the display switch, Single / Multi-band and the release. The meters take
// the height the screen leaves.

const FADER_COLUMN = 60; // ZeroVerticalFader's column
const GRID_GAP = 8;
/** Under the fader rail: its value box. Under the bars: hold read-outs and the mode button. */
const BELOW_BARS = 40;

function useSize<T extends HTMLElement>(): [React.RefObject<T | null>, { w: number; h: number }] {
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

/**
 * One gain fader. While LINK is on, moving it moves the other fader by the same amount (one
 * gesture for both), keeping the offset the two had when the finger went down.
 */
function GainFader({
  title,
  fader,
  own,
  other,
  linked,
  height,
}: {
  title: string;
  fader: 'threshold' | 'output';
  own: ParamControl;
  other: ParamControl;
  linked: boolean;
  height: number;
}) {
  const { missing } = useActiveInstance();
  const gesture = useRef<{ offset: number } | null>(null);
  const db = gainDbFromNorm(own.param?.value ?? 1);
  return (
    <Box
      sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: FADER_COLUMN }}
    >
      <Box sx={{ height: METER_HEADER, display: 'flex', alignItems: 'flex-start' }}>
        <Typography
          sx={{ fontSize: '0.75rem', fontWeight: 600, color: 'primary.main', lineHeight: 1.2 }}
        >
          {title}
        </Typography>
      </Box>
      <ZeroVerticalFader
        ariaLabel={title}
        position={own.param?.value ?? 1}
        defaultPosition={1}
        marks={GAIN_MARKS}
        valueText={formatGainDb(db)}
        parseValue={(text) => {
          const typed = parseGainDb(text);
          return typed === null ? null : gainNormFromDb(typed);
        }}
        height={height}
        disabled={missing || own.param === undefined}
        onBegin={() => {
          own.begin();
          if (linked && other.param) {
            // The offset is always Output - Threshold, as in the plugin.
            const otherDb = gainDbFromNorm(other.param.value);
            gesture.current = { offset: fader === 'threshold' ? otherDb - db : db - otherDb };
            other.begin();
          } else {
            gesture.current = null;
          }
        }}
        onChange={(pos) => {
          own.set(pos);
          const g = gesture.current;
          if (!g) return;
          const ownDb = gainDbFromNorm(pos);
          const otherDb =
            fader === 'threshold'
              ? linkedOutputDb(ownDb, g.offset)
              : linkedThresholdDb(ownDb, g.offset);
          other.set(gainNormFromDb(otherDb));
        }}
        onEnd={() => {
          own.end();
          if (gesture.current) other.end();
          gesture.current = null;
        }}
      />
    </Box>
  );
}

export function ZeroLimitView() {
  const { missing } = useActiveInstance();
  const threshold = useParam('THRESHOLD');
  const output = useParam('OUTPUT_GAIN');
  const link = useParam('LINK');
  const linkOn = isOn(link.param?.value ?? 0);
  const [areaRef, area] = useSize<HTMLDivElement>();

  const barHeight = Math.max(120, area.h - METER_HEADER - BELOW_BARS - METER_FOOTER);
  const centerWidth = Math.max(120, area.w - FADER_COLUMN * 2 - GRID_GAP * 2);

  return (
    <ControlScreen title="ZeroLimit">
      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          overscrollBehavior: 'contain',
          scrollbarWidth: 'none',
          '&::-webkit-scrollbar': { display: 'none' },
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <Paper
          elevation={2}
          sx={{ p: 1.5, flex: '1 0 auto', display: 'flex', flexDirection: 'column', gap: 1.5 }}
        >
          <Box ref={areaRef} sx={{ flex: '1 1 0', minHeight: 300, position: 'relative' }}>
            {area.w > 0 && (
              <Box
                sx={{
                  display: 'grid',
                  gridTemplateColumns: `${FADER_COLUMN}px 1fr ${FADER_COLUMN}px`,
                  gap: `${GRID_GAP}px`,
                  alignItems: 'flex-start',
                }}
              >
                {/* ‹ Link › centred on the label row, as in the plugin. */}
                <Box
                  component="button"
                  type="button"
                  aria-pressed={linkOn}
                  aria-label="Link Threshold and Output"
                  disabled={missing || !link.param}
                  onClick={() => link.commit(linkOn ? 0 : 1)}
                  sx={{
                    position: 'absolute',
                    top: -2,
                    left: '50%',
                    transform: 'translateX(-50%)',
                    zIndex: 2,
                    px: 1.25,
                    height: 24,
                    borderRadius: 1,
                    border: '2px solid',
                    borderColor: linkOn ? 'primary.main' : 'divider',
                    bgcolor: linkOn ? 'primary.main' : 'transparent',
                    color: linkOn ? 'background.paper' : 'text.primary',
                    fontFamily: 'inherit',
                    fontSize: '0.8rem',
                    letterSpacing: 0.5,
                    cursor: 'pointer',
                    touchAction: 'manipulation',
                    '&:disabled': { opacity: 0.5 },
                  }}
                >
                  ‹ Link ›
                </Box>
                <GainFader
                  title="THRESHOLD"
                  fader="threshold"
                  own={threshold}
                  other={output}
                  linked={linkOn}
                  height={barHeight}
                />
                <MeterCenter width={centerWidth} height={barHeight} />
                <GainFader
                  title="OUTPUT"
                  fader="output"
                  own={output}
                  other={threshold}
                  linked={linkOn}
                  height={barHeight}
                />
              </Box>
            )}
          </Box>
          <ControlsPanel />
        </Paper>
      </Box>
    </ControlScreen>
  );
}
