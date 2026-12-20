// The algorithm chooser (the plugin's AlgorithmPicker): the 8 diagrams, the current one marked.
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Dialog from '@mui/material/Dialog';
import { alpha } from '@mui/material/styles';
import { monoFontFamily } from '../../../design';
import { AlgorithmDiagram } from './AlgorithmDiagram';
import { ALGORITHMS } from './algorithms';
import { VOICE_STRIP } from './labels';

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
            m: 1.5,
            p: 1.5,
            width: 'calc(100% - 24px)',
            maxWidth: 560,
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
          mb: 1,
        }}
      >
        ALGORITHM
      </Box>
      <Box
        role="radiogroup"
        aria-label="Algorithm"
        sx={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 1 }}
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
              <Box sx={{ width: '100%', aspectRatio: '1 / 1' }}>
                <AlgorithmDiagram algorithm={a} boxSize={14} selected={on} />
              </Box>
              <Box sx={{ fontFamily: monoFontFamily, fontSize: 12, color: '#e0e0e0' }}>
                {a.label}
              </Box>
            </ButtonBase>
          );
        })}
      </Box>
    </Dialog>
  );
}
