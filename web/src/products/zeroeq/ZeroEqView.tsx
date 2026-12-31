import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import { useEffect, useState } from 'react';
import { ControlScreen, useActiveInstance, useInvokeCommand, useParam } from '../../core';
import {
  BandColumns,
  METER_PAD,
  OUTPUT_RAIL_TOP,
  OutputFader,
  OutputMeters,
  STRIP_HEIGHT,
} from './BandStrip';
import {
  ANALYZER_MODES,
  choiceIndex,
  choiceNorm,
  EQ_DB_RANGE_DEFAULT_IDX,
  EQ_DB_RANGES,
} from './bands';
import { SpectrumGraph } from './SpectrumGraph';

// ZeroEQ on the phone. Portrait: the graph alone on top (spectrum, curve, band nodes), then the
// band strip: a fixed header column, the eleven band columns scrolling sideways, and the output
// meter and fader fixed on the right. Landscape (600 px and wider): the plugin window as is: the
// graph with the output meter beside it, the band columns and the OUTPUT fader below.
// The ∨ / ∧ button on the graph (above 20k) closes and opens the row below the graph, which then
// takes the whole height.

const WIDE_LAYOUT = 600;
const GAP = 8;
const METER_W = 44;
/** Fader title, value box and thumb room around the fader's travel. */
const FADER_CHROME = 66;
const FADER_H = STRIP_HEIGHT - FADER_CHROME;
/** Portrait: how far the meter beside the fader reaches past the rail at both ends (the value box
 *  above the rail and the strip's end allow no more). */
const METER_OVERHANG = 8;
/** The fader column (60) plus room for its scale labels ("+24"), which run past it. */
const FADER_W = 66;
/** Portrait: how far the OUTPUT fader moves left towards the meter beside it. */
const FADER_PULL = 18;
const MIN_GRAPH_H = 150;
/** Left free under the strip so sub-pixel positions never push its last row past the edge. */
const FIT_SLACK = 2;
/** Landscape on a phone is low: the graph gives way first, so the band strip stays whole (its
 *  knobs take vertical drags, so scrolling the screen there would be awkward). */
const MIN_GRAPH_H_WIDE = 90;

/** Where the phone remembers whether ZeroEQ's knob rows are open. */
const BANDS_OPEN_KEY = 'jmremote.zeroeq.bandsOpen';

function readBandsOpen(): boolean {
  try {
    return localStorage.getItem(BANDS_OPEN_KEY) !== '0';
  } catch {
    return true;
  }
}

function storeBandsOpen(open: boolean): void {
  try {
    localStorage.setItem(BANDS_OPEN_KEY, open ? '1' : '0');
  } catch {
    // Private mode or storage off: the choice lasts until the page reloads.
  }
}

/** The size of an element, through a callback ref (the measured element may mount later or be
 *  swapped when the layout changes). */
function useSize<T extends HTMLElement>(
  /** Round the height up (something that must fit), not down (room to fill). */
  roundHeightUp = false,
): [(el: T | null) => void, { w: number; h: number }] {
  const [el, setEl] = useState<T | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  // One justified effect: observes the element's size (external system).
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      const w = Math.floor(r?.width ?? 0);
      const h = (roundHeightUp ? Math.ceil : Math.floor)(r?.height ?? 0);
      setSize((prev) => (prev.w !== w || prev.h !== h ? { w, h } : prev));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [el, roundHeightUp]);
  return [setEl, size];
}

/** Everything under the header. ZeroStrip shows it for an EQ in its chain. */
export function ZeroEqPanel({
  onResetAll,
  takeTurns = false,
}: {
  onResetAll: () => void;
  /** In landscape on a screen too low for both, ∨ / ∧ switch between the graph and the knobs
   *  (without this the graph gets as low as it can, and then the page scrolls). */
  takeTurns?: boolean;
}) {
  const analyzer = useParam('ANALYZER_MODE');
  const range = useParam('EQ_DB_RANGE');
  const { missing } = useActiveInstance();
  const [selected, setSelected] = useState<number | null>(null);
  // The knob rows can be closed (∧ / ∨ on the graph) to give the graph the whole screen.
  const [bandsOpen, setBandsOpen] = useState(readBandsOpen);
  const toggleBands = () => {
    setBandsOpen((open) => {
      storeBandsOpen(!open);
      return !open;
    });
  };
  const [areaRef, area] = useSize<HTMLDivElement>();
  // The band strip as laid out (its rows can come out a little taller than planned on some
  // browsers): the graph takes what is left.
  const [stripRef, strip] = useSize<HTMLDivElement>(true);

  const modeCount = ANALYZER_MODES.length;
  const analyzerIdx = choiceIndex(analyzer.param?.value ?? choiceNorm(3, modeCount), modeCount);
  const showPre = analyzerIdx === 1 || analyzerIdx === 3;
  const showPost = analyzerIdx === 2 || analyzerIdx === 3;
  const spectrumOn = analyzerIdx !== 0;
  const rangeIdx = choiceIndex(
    range.param?.value ?? choiceNorm(EQ_DB_RANGE_DEFAULT_IDX, EQ_DB_RANGES.length),
    EQ_DB_RANGES.length,
  );
  const disabled = missing;

  const wide = area.w >= WIDE_LAYOUT;
  const graphW = Math.max(0, wide ? area.w - METER_W - GAP : area.w);
  const stripH = Math.max(STRIP_HEIGHT, strip.h);
  const graphH = bandsOpen
    ? Math.max(wide ? MIN_GRAPH_H_WIDE : MIN_GRAPH_H, area.h - stripH - GAP - FIT_SLACK)
    : Math.max(MIN_GRAPH_H_WIDE, area.h - FIT_SLACK);

  const knobsOnly =
    takeTurns && wide && bandsOpen && area.h < MIN_GRAPH_H_WIDE + GAP + STRIP_HEIGHT;

  const graph = (
    <SpectrumGraph
      width={graphW}
      height={graphH}
      rangeIndex={rangeIdx}
      onRangeIndex={(i) => range.commit(choiceNorm(i, EQ_DB_RANGES.length))}
      showPre={showPre}
      showPost={showPost}
      spectrumOn={spectrumOn}
      onToggleSpectrum={() => analyzer.commit(choiceNorm(spectrumOn ? 0 : 3, modeCount))}
      onResetAll={onResetAll}
      selected={selected}
      onSelect={setSelected}
      bandsOpen={bandsOpen}
      onToggleBands={toggleBands}
      disabled={disabled}
    />
  );
  const fader = <OutputFader height={FADER_H} />;
  // The meters beside the fader, where they are not beside the graph.
  const metersAndFader = (
    <Box sx={{ display: 'flex', alignItems: 'flex-start', flexShrink: 0 }}>
      <Box sx={{ pt: `${OUTPUT_RAIL_TOP - METER_OVERHANG - METER_PAD}px` }}>
        <OutputMeters height={FADER_H + METER_OVERHANG * 2} />
      </Box>
      {/* The fader column keeps room left of its rail: pull it in towards the meter. */}
      <Box sx={{ width: FADER_W, ml: `${-FADER_PULL}px` }}>{fader}</Box>
    </Box>
  );

  return (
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
              {!knobsOnly && (
                <Box sx={{ display: 'flex', gap: `${GAP}px`, alignItems: 'flex-start' }}>
                  {graph}
                  <OutputMeters height={graphH - 12} />
                </Box>
              )}
              {bandsOpen && (
                <Box
                  ref={stripRef}
                  sx={{
                    display: 'flex',
                    gap: `${GAP}px`,
                    alignItems: 'flex-start',
                    flexShrink: 0,
                  }}
                >
                  <BandColumns
                    selected={selected}
                    disabled={disabled}
                    onShowGraph={knobsOnly ? toggleBands : undefined}
                  />
                  {knobsOnly ? (
                    metersAndFader
                  ) : (
                    <Box sx={{ width: FADER_W, flexShrink: 0 }}>{fader}</Box>
                  )}
                </Box>
              )}
            </>
          ) : (
            <>
              {graph}
              {bandsOpen && (
                <Box
                  ref={stripRef}
                  sx={{ display: 'flex', gap: '6px', alignItems: 'flex-start', flexShrink: 0 }}
                >
                  <BandColumns selected={selected} disabled={disabled} />
                  {metersAndFader}
                </Box>
              )}
            </>
          ))}
      </Box>
    </Paper>
  );
}

export function ZeroEqView() {
  const invoke = useInvokeCommand();
  return (
    <ControlScreen title="ZeroEQ">
      <ZeroEqPanel onResetAll={() => invoke({ command: 'zeroeq.resetAll', args: {} })} />
    </ControlScreen>
  );
}
