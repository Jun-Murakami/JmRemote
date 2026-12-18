import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import type { ReactNode } from 'react';
import { ProductHeader } from '../../design';
import { useActiveInstance, useConnectionPhase } from '../hooks';
import { StatusChip } from './StatusChip';

interface ControlScreenProps {
  /** Product name shown in the header. */
  title: string;
  children: ReactNode;
}

/**
 * The frame of every instance control screen (docs/05 §2): full-height, non-scrolling column
 * inside the safe area; header with back, product name, Identify and the connection state; the
 * "plugin was closed" banner when the instance disappears. Product views fill in the rest.
 */
export function ControlScreen({ title, children }: ControlScreenProps) {
  const { missing, leave, identify } = useActiveInstance();
  const phase = useConnectionPhase();
  return (
    <Box
      sx={{
        height: '100dvh',
        display: 'flex',
        flexDirection: 'column',
        p: 1.5,
        pt: 'max(12px, env(safe-area-inset-top))',
        pb: 'max(12px, env(safe-area-inset-bottom))',
        gap: 1.25,
        overflow: 'hidden',
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        <Button
          size="small"
          variant="outlined"
          onClick={leave}
          sx={{ flexShrink: 0, touchAction: 'manipulation' }}
        >
          ← 一覧
        </Button>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <ProductHeader
            name={title}
            right={
              <Stack direction="row" spacing={0.75} alignItems="center">
                <Button
                  size="small"
                  variant="text"
                  onClick={identify}
                  sx={{ color: 'text.secondary', minWidth: 0, touchAction: 'manipulation' }}
                >
                  Identify
                </Button>
                <StatusChip
                  label={phase === 'demo' ? 'DEMO' : phase === 'connected' ? 'LIVE' : 'SYNC'}
                  demo={phase === 'demo'}
                />
              </Stack>
            }
          />
        </Box>
      </Box>

      {missing && (
        <Alert severity="error">プラグインが閉じられました。一覧画面に戻ってください。</Alert>
      )}

      {children}
    </Box>
  );
}
