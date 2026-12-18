import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import { useEffect, useRef, useState } from 'react';
import { ControlScreen, useActiveInstance, useInvokeCommand, useParam } from '../../core';
import { BandColumns, OutputFader, OutputMeters, STRIP_HEIGHT } from './BandStrip';
import {
  ANALYZER_MODES,
  choiceIndex,
  choiceNorm,
  EQ_DB_RANGE_DEFAULT_IDX,
  EQ_DB_RANGES,
  OUTPUT,
} from './bands';
import { SpectrumGraph } from './SpectrumGraph';
import { useBands } from './useBands';

// ZeroEQ on the phone. Portrait: the graph alone on top (spectrum, curve, band nodes), then the
// band strip: a fixed header column, the eleven band columns scrolling sideways, and the output
// meter and fader fixed on the right. Landscape (600 px and wider): the plugin window as is: the
// graph with the output meter beside it, the band columns and the OUTPUT fader below.

const WIDE_LAYOUT = 600;
const GAP = 8;
const METER_W = 44;
/** Fader title, thumb room and value box around the fader's travel. */
const FADER_CHROME = 66;
/** The fader column (60) plus room for its scale labels ("+24"), which run past it. */
const FADER_W = 66;
const MIN_GRAPH_H = 150;
/** Landscape on a phone is low: the graph gives way first, so the band strip stays whole (its
 *  knobs take vertical drags, so scrolling the screen there would be awkward). */
const MIN_GRAPH_H_WIDE = 90;

function useSize<T extends HTMLElement>(): [React.RefObject<T | null>, { w: number; h: number }] {
  const ref = useRef<T | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  // One justified effect: observes the element's size (external system).
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      const w = Math.floor(r?.width ?? 0);
      const h = Math.floor(r?.height ?? 0);
      setSize((prev) => (prev.w !== w || prev.h !== h ? { w, h } : prev));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

export function ZeroEqView() {
  const bands = useBands();
  const output = useParam('OUTPUT_GAIN');
  const analyzer = useParam('ANALYZER_MODE');
  const range = useParam('EQ_DB_RANGE');
  const invoke = useInvokeCommand();
  const { missing } = useActiveInstance();
  const [selected, setSelected] = useState<number | null>(null);
  const [areaRef, area] = useSize<HTMLDivElement>();

  const modeCount = ANALYZER_MODES.length;
  const analyzerIdx = choiceIndex(analyzer.param?.value ?? choiceNorm(3, modeCount), modeCount);
  const showPre = analyzerIdx === 1 || analyzerIdx === 3;
  const showPost = analyzerIdx === 2 || analyzerIdx === 3;
  const spectrumOn = analyzerIdx !== 0;
  const rangeIdx = choiceIndex(
    range.param?.value ?? choiceNorm(EQ_DB_RANGE_DEFAULT_IDX, EQ_DB_RANGES.length),
    EQ_DB_RANGES.length,
  );
  const outputDb = OUTPUT.fromNorm(output.param?.value ?? 0.5);
  const disabled = missing;

  const wide = area.w >= WIDE_LAYOUT;
  const graphW = Math.max(0, wide ? area.w - METER_W - GAP : area.w);
  const graphH = Math.max(wide ? MIN_GRAPH_H_WIDE : MIN_GRAPH_H, area.h - STRIP_HEIGHT - GAP);

  const graph = (
    <SpectrumGraph
      bands={bands}
      width={graphW}
      height={graphH}
      rangeIndex={rangeIdx}
      onRangeIndex={(i) => range.commit(choiceNorm(i, EQ_DB_RANGES.length))}
      showPre={showPre}
      showPost={showPost}
      spectrumOn={spectrumOn}
      onToggleSpectrum={() => analyzer.commit(choiceNorm(spectrumOn ? 0 : 3, modeCount))}
      onResetAll={() => invoke({ command: 'zeroeq.resetAll', args: {} })}
      selected={selected}
      onSelect={setSelected}
      disabled={disabled}
    />
  );
  const fader = (
    <OutputFader control={output} outputDb={outputDb} height={STRIP_HEIGHT - FADER_CHROME} />
  );

  return (
    <ControlScreen title="ZeroEQ">
      <Paper
        elevation={2}
        sx={{ flex: 1, minHeight: 0, p: 1, display: 'flex', flexDirection: 'column' }}
      >
        <Box
          ref={areaRef}
          sx={{
            flex: 1,
            minHeight: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: `${GAP}px`,
            // Only a screen too low for even the smallest graph scrolls.
            overflowY: 'auto',
            overscrollBehavior: 'contain',
            scrollbarWidth: 'none',
            '&::-webkit-scrollbar': { display: 'none' },
          }}
        >
          {area.w > 0 &&
            (wide ? (
              <>
                <Box sx={{ display: 'flex', gap: `${GAP}px`, alignItems: 'flex-start' }}>
                  {graph}
                  <OutputMeters height={graphH - 12} />
                </Box>
                <Box sx={{ display: 'flex', gap: `${GAP}px`, height: STRIP_HEIGHT }}>
                  <BandColumns bands={bands} selected={selected} disabled={disabled} />
                  <Box sx={{ width: FADER_W, flexShrink: 0 }}>{fader}</Box>
                </Box>
              </>
            ) : (
              <>
                {graph}
                <Box sx={{ display: 'flex', gap: '6px', height: STRIP_HEIGHT }}>
                  <BandColumns bands={bands} selected={selected} disabled={disabled} />
                  <Box sx={{ flexShrink: 0, pt: '10px' }}>
                    <OutputMeters height={STRIP_HEIGHT - 40} />
                  </Box>
                  <Box sx={{ width: FADER_W, flexShrink: 0 }}>{fader}</Box>
                </Box>
              </>
            ))}
        </Box>
      </Paper>
    </ControlScreen>
  );
}
