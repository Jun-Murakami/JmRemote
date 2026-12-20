// The algorithm chooser (the plugin's AlgorithmPicker): the 8 diagrams, the current one marked.
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Dialog from '@mui/material/Dialog';
import { alpha } from '@mui/material/styles';
import { useSyncExternalStore } from 'react';
import { monoFontFamily } from '../../../design';
import { AlgorithmDiagram } from './AlgorithmDiagram';
import { ALGORITHMS } from './algorithms';
import { VOICE_STRIP } from './labels';

// Geometry of the dialog, so the grid can be sized to fit the screen without scrolling.
const PAPER_MARGIN = 12; // m: 1.5
const PAPER_PAD = 12; // p: 1.5
const TITLE_H = 24; // the ALGORITHM caption and its margin
const GRID_GAP = 8;
const TILE_PAD_W = 14; // tile padding (6 + 6) and border (1 + 1)
const TILE_PAD_H = 36; // tile padding and border, the gap and the label line
const MAX_DIAGRAM = 120;
const MIN_DIAGRAM = 40;

export interface PickerLayout {
  cols: number;
  /** The diagram's side in px. */
  diagram: number;
}

/**
 * Picks 8x1, 4x2 or 2x4 and the diagram size so the whole grid fits a w x h screen: the
 * arrangement with the biggest diagrams wins (ties go to 4x2, the plugin's arrangement).
 */
export function pickerLayout(w: number, h: number): PickerLayout {
  const chrome = 2 * (PAPER_MARGIN + PAPER_PAD) + 2;
  const availW = w - chrome;
  const availH = h - chrome - TITLE_H;
  let best: PickerLayout = { cols: 4, diagram: MIN_DIAGRAM };
  let bestSize = -1;
  for (const cols of [4, 8, 2]) {
    const rows = ALGORITHMS.length / cols;
    const byW = (availW - (cols - 1) * GRID_GAP) / cols - TILE_PAD_W;
    const byH = (availH - (rows - 1) * GRID_GAP) / rows - TILE_PAD_H;
    const size = Math.floor(Math.min(byW, byH, MAX_DIAGRAM));
    if (size > bestSize) {
      bestSize = size;
      best = { cols, diagram: Math.max(MIN_DIAGRAM, size) };
    }
  }
  return best;
}

function subscribeResize(onChange: () => void): () => void {
  window.addEventListener('resize', onChange);
  return () => window.removeEventListener('resize', onChange);
}
const readViewport = () => `${window.innerWidth}x${window.innerHeight}`;

function useViewport(): { w: number; h: number } {
  const key = useSyncExternalStore(subscribeResize, readViewport, () => '1024x768');
  const [w, h] = key.split('x').map(Number);
  return { w, h };
}

export function AlgorithmPicker({
  open,
  value,
  onSelect,
  onClose,
}: {
  open: boolean;
  /** The current algorithm's index (0..7). */
  value: number;
  onSelect: (index: number) => void;
  onClose: () => void;
}) {
  const { w, h } = useViewport();
  const { cols, diagram } = pickerLayout(w, h);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      aria-label="Algorithm"
      slotProps={{
        paper: {
          sx: {
            bgcolor: '#1e1e1e',
            backgroundImage: 'none',
            border: '1px solid rgba(255,255,255,0.12)',
            m: `${PAPER_MARGIN}px`,
            p: `${PAPER_PAD}px`,
            width: 'auto',
            maxWidth: 'none',
            maxHeight: 'none',
            overflow: 'hidden',
          },
        },
      }}
    >
      <Box
        sx={{
          fontSize: 11,
          fontWeight: 700,
          letterSpacing: '0.12em',
          color: '#e0e0e0',
          textAlign: 'center',
          lineHeight: '16px',
          mb: 1,
        }}
      >
        ALGORITHM
      </Box>
      <Box
        role="radiogroup"
        aria-label="Algorithm"
        sx={{
          display: 'grid',
          gridTemplateColumns: `repeat(${cols}, ${diagram + TILE_PAD_W}px)`,
          gap: `${GRID_GAP}px`,
        }}
      >
        {ALGORITHMS.map((a, i) => {
          const on = i === value;
          return (
            <ButtonBase
              key={a.label}
              role="radio"
              aria-checked={on}
              aria-label={`Algorithm ${a.label}`}
              onClick={() => {
                onSelect(i);
                onClose();
              }}
              sx={{
                flexDirection: 'column',
                gap: 0.5,
                p: 0.75,
                borderRadius: 1,
                border: '1px solid',
                borderColor: on ? VOICE_STRIP : 'rgba(160,160,160,0.25)',
                bgcolor: on ? alpha(VOICE_STRIP, 0.12) : 'transparent',
              }}
            >
              <Box sx={{ width: diagram, height: diagram }}>
                <AlgorithmDiagram algorithm={a} boxSize={14} selected={on} />
              </Box>
              <Box
                sx={{
                  fontFamily: monoFontFamily,
                  fontSize: 12,
                  lineHeight: '14px',
                  color: '#e0e0e0',
                }}
              >
                {a.label}
              </Box>
            </ButtonBase>
          );
        })}
      </Box>
    </Dialog>
  );
}
