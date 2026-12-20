// Full mode: Synth81Z's panel nearly as its plugin window draws it (Synth81Z webui App.tsx), at
// the window's full size: the voice column (ALGORITHM / LFO / MOD WHEEL, PORTAMENT, FUNCTION), the
// four operator rows between their signal lanes, and the LCD row (the effect rack shared with
// Synth-80, MASTER TUNE, POLYPHONY) with VOLUME. A phone scrolls over it, a tablet in landscape
// shrinks it to its width.
//
// PERFORMANCE mode: the plugin shows its 8-part mixer in place of the voice editor, and the
// panel's voice parameters belong to SINGLE. The phone says so there instead (the effect rack and
// VOLUME stay: they are shared by both modes).
import Box from '@mui/material/Box';
import { useInstanceState, useParamSelect } from '../../../core';
import { EffectLcdRow } from '../../synth80/editor/EffectLcdRow';
import { LcdSegments } from '../../synth80/editor/lcdParts';
import { ScaledPanel, TABLET_FIT_MIN_W } from '../../synth80/editor/ScaledPanel';
import type { MasterRange } from '../../synth80fx/rack';
import { GLOBAL, PANEL_OPS, rawOf, VOICE, VOICE_RANGES } from '../params';
import { readSynth81zState } from '../state';
import { algorithmAt } from './algorithms';
import { FlowLanes } from './FlowLanes';
import { POLYPHONY_LABELS } from './labels';
import { MasterTune } from './MasterTune';
import {
  AlgorithmSection,
  FunctionSection,
  LfoSection,
  ModWheelSection,
  OpColumnHeadings,
  OperatorPanel,
  OperatorRow,
  PortamentoSection,
  VoicePanel,
} from './sections';

/** VOLUME: -30 .. +12 dB, marked as the plugin's (12 / 0 / -8 / -16 / -24). */
export const SYNTH81Z_MASTER: MasterRange = { maxDb: 12, marks: [12, 0, -8, -16, -24] };

/** The plugin window's content width at full size (its 1420 px window less the frame). */
export const PANEL_W = 1388;
/** The voice column and the operator block's height. */
const TOP_H = 634;
const VOICE_W = 393;
const LANE_W = 40;
const LANE_GAP = 4;
const OP_HEAD_H = 46;
const OP_ROW_GAP = 8;
const OP_ROW_H = (TOP_H - OP_HEAD_H - 3 * OP_ROW_GAP) / 4;

/** OP1..OP4's row centres from the operator block's top (where the lanes start). */
export const OP_ROW_CENTERS = PANEL_OPS.map(
  (_, i) => OP_HEAD_H + i * (OP_ROW_H + OP_ROW_GAP) + OP_ROW_H / 2,
);

function VoiceColumn() {
  return (
    <VoicePanel>
      <Box
        sx={{
          width: VOICE_W,
          flexShrink: 0,
          display: 'grid',
          gridTemplateRows: 'repeat(3, minmax(0, 1fr))',
          height: TOP_H,
        }}
      >
        <AlgorithmSection />
        <LfoSection />
        <Box sx={{ display: 'grid', gridTemplateColumns: '0.82fr 1fr 1.6fr', minHeight: 0 }}>
          <ModWheelSection />
          <PortamentoSection />
          <FunctionSection />
        </Box>
      </Box>
    </VoicePanel>
  );
}

/**
 * The signal lanes beside the operator rows. They follow ALGORITHM and whether FEEDBACK is on by
 * themselves (useParamSelect), so a Feedback drag redraws only the lanes, and only when feedback
 * turns on or off, not the four operator rows.
 */
function OperatorLanes({ side }: { side: 'modulation' | 'carrier' }) {
  const algorithm = useParamSelect(VOICE.ALGORITHM, (p) => algorithmAt(p?.value ?? 0));
  const feedbackOn = useParamSelect(
    VOICE.FEEDBACK,
    (p) => rawOf(VOICE_RANGES.FEEDBACK, p?.value) > 0,
  );
  return (
    <FlowLanes
      algorithm={algorithm}
      side={side}
      rowCenters={OP_ROW_CENTERS}
      width={LANE_W}
      height={TOP_H}
      feedbackOn={side === 'modulation' ? feedbackOn : undefined}
    />
  );
}

function OperatorBlock() {
  return (
    <OperatorPanel>
      <Box sx={{ display: 'flex', gap: `${LANE_GAP}px`, flex: 1, minWidth: 0, height: TOP_H }}>
        <OperatorLanes side="modulation" />
        <Box
          sx={{
            flex: 1,
            minWidth: 0,
            display: 'flex',
            flexDirection: 'column',
            gap: `${OP_ROW_GAP}px`,
          }}
        >
          <Box sx={{ height: OP_HEAD_H - OP_ROW_GAP, flexShrink: 0 }}>
            <OpColumnHeadings height={OP_HEAD_H - OP_ROW_GAP} />
          </Box>
          {PANEL_OPS.map((op) => (
            <OperatorRow key={op} op={op} height={OP_ROW_H} />
          ))}
        </Box>
        <OperatorLanes side="carrier" />
      </Box>
    </OperatorPanel>
  );
}

/** PERFORMANCE: what the plugin shows in place of the voice editor, and the way back. */
export function PerformanceNotice({
  shared = 'the effects and VOLUME below work in both modes.',
}: {
  /** What still works in PERFORMANCE on this screen. */
  shared?: string;
} = {}) {
  return (
    <Box
      role="note"
      sx={{
        flexShrink: 0,
        borderRadius: 1,
        border: '1px dashed rgba(255,255,255,0.25)',
        bgcolor: 'rgba(0,0,0,0.25)',
        px: 1.5,
        py: 1.25,
        fontSize: 13,
        lineHeight: 1.5,
        color: '#c8c8c8',
      }}
    >
      <Box component="span" sx={{ fontWeight: 700, letterSpacing: '0.1em', color: '#e0e0e0' }}>
        PERFORMANCE
      </Box>
      {` — the parts are edited in the plugin's mixer. Switch to SINGLE to edit the voice here; ${shared}`}
    </Box>
  );
}

export function FullEditor() {
  const performance = readSynth81zState(useInstanceState()).mode === 'performance';
  return (
    <>
      {performance && <PerformanceNotice />}
      <ScaledPanel
        designWidth={PANEL_W}
        fitMinWidth={TABLET_FIT_MIN_W}
        sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: 1.5 }}
      >
        {!performance && (
          <Box sx={{ display: 'flex', gap: `${LANE_GAP}px` }}>
            <VoiceColumn />
            <OperatorBlock />
          </Box>
        )}
        <EffectLcdRow
          masterRange={SYNTH81Z_MASTER}
          settings={
            <>
              <MasterTune />
              <LcdSegments id={GLOBAL.POLYPHONY} title="POLYPHONY" options={POLYPHONY_LABELS} />
            </>
          }
        />
      </ScaledPanel>
    </>
  );
}
