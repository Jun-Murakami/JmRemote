// LCD controls of the panel's bottom row: the OVERSAMPLING / POLYPHONY button rows and EFFECT
// LOCK, drawn like the plugin's LCD (shared by Full mode, the EFFECT page and the GLOBAL page).
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import { useActiveInstance, useParam } from '../../../core';
import { LCD_FILL, LCD_INK, LCD_INK_LIGHT } from '../../synth80fx/lcd';
import { isOn } from '../../synth80fx/rack';
import { GLOBAL } from '../params';
import { horizontalGroupRadius } from './panel';

/** A row of LCD buttons for one enum parameter (OVERSAMPLING / POLYPHONY). */
export function LcdSegments({
  id,
  title,
  options,
}: {
  id: string;
  title: string;
  options: readonly string[];
}) {
  const { missing } = useActiveInstance();
  const control = useParam(id);
  const n = options.length;
  const current = Math.round((control.param?.value ?? 0) * (n - 1));
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 0.5 }}>
      <Box sx={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.08em', color: LCD_INK }}>
        {title}
      </Box>
      <Box sx={{ display: 'flex' }} role="radiogroup" aria-label={title}>
        {options.map((opt, i) => {
          const on = i === current;
          return (
            <ButtonBase
              disableRipple
              key={opt}
              role="radio"
              aria-checked={on}
              disabled={missing || control.param === undefined}
              onClick={() => control.commit(n > 1 ? i / (n - 1) : 0)}
              sx={{
                minWidth: 34,
                height: 26,
                px: 0.5,
                fontSize: 11,
                fontWeight: on ? 700 : 500,
                color: on ? LCD_INK_LIGHT : LCD_INK,
                bgcolor: on ? LCD_FILL : 'transparent',
                border: `1px solid ${LCD_INK}`,
                ml: i === 0 ? 0 : '-1px',
                borderRadius: horizontalGroupRadius(i, n),
              }}
            >
              {opt}
            </ButtonBase>
          );
        })}
      </Box>
    </Box>
  );
}

function LockIcon({ open }: { open: boolean }) {
  return (
    <svg width={12} height={12} viewBox="0 0 24 24" aria-hidden="true" style={{ display: 'block' }}>
      <path
        fill="currentColor"
        d={
          open
            ? 'M12 17c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2m6-9h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6h1.9c0-1.71 1.39-3.1 3.1-3.1s3.1 1.39 3.1 3.1v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2m0 12H6V10h12z'
            : 'M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2m-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2m3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1s3.1 1.39 3.1 3.1z'
        }
      />
    </svg>
  );
}

/** EFFECT LOCK: keeps the effect chain when another patch is loaded. */
export function EffectLock({ disabled }: { disabled: boolean }) {
  const lock = useParam(GLOBAL.EFFECT_LOCK);
  const on = isOn(lock);
  return (
    <ButtonBase
      disableRipple
      aria-pressed={on}
      disabled={disabled || lock.param === undefined}
      onClick={() => lock.commit(on ? 0 : 1)}
      sx={{
        height: 26,
        px: 1,
        gap: 0.5,
        borderRadius: '4px',
        border: `1px solid ${LCD_INK}`,
        fontSize: 10,
        fontWeight: 700,
        letterSpacing: '0.06em',
        color: on ? LCD_INK_LIGHT : LCD_INK,
        bgcolor: on ? LCD_FILL : 'transparent',
      }}
    >
      <LockIcon open={!on} />
      EFFECT LOCK
    </ButtonBase>
  );
}
