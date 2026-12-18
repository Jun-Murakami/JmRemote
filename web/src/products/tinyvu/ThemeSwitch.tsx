import Switch from '@mui/material/Switch';
import { useTheme } from '@mui/material/styles';

// The plugin's Dark / Light switch (webui MaterialUISwitch: sun / moon thumb) at a finger size.
// On = Dark, as in the plugin.

const WIDTH = 52;
const HEIGHT = 30;
const THUMB = 22;
const MARGIN = 4;

const SUN =
  'M9.305 1.667V3.75h1.389V1.667h-1.39zm-4.707 1.95l-.982.982L5.09 6.072l.982-.982-1.473-1.473zm10.802 0L13.927 5.09l.982.982 1.473-1.473-.982-.982zM10 5.139a4.872 4.872 0 00-4.862 4.86A4.872 4.872 0 0010 14.862 4.872 4.872 0 0014.86 10 4.872 4.872 0 0010 5.139zm0 1.389A3.462 3.462 0 0113.471 10a3.462 3.462 0 01-3.473 3.472A3.462 3.462 0 016.527 10 3.462 3.462 0 0110 6.528zM1.665 9.305v1.39h2.083v-1.39H1.666zm14.583 0v1.39h2.084v-1.39h-2.084zM5.09 13.928L3.616 15.4l.982.982 1.473-1.473-.982-.982zm9.82 0l-.982.982 1.473 1.473.982-.982-1.473-1.473zM9.305 16.25v2.083h1.389V16.25h-1.39z';
const MOON = 'M19.2 10.8a6.7 6.7 0 11-6.6-6.6 4.8 4.8 0 006.6 6.6z';

const glyph = (path: string, color: string) =>
  `url('data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" height="${THUMB}" width="${THUMB}" viewBox="0 0 20 20"><path fill="${encodeURIComponent(color)}" d="${path}"/></svg>')`;

export interface ThemeSwitchProps {
  dark: boolean;
  disabled?: boolean;
  onChange: (dark: boolean) => void;
}

export function ThemeSwitch({ dark, disabled = false, onChange }: ThemeSwitchProps) {
  const theme = useTheme();
  const thumbOff = theme.palette.text.secondary; // sun (Light selected): bright thumb
  const thumbOn = '#3a4347'; // moon (Dark selected): the panel grey-green, darker
  const glyphOff = '#4d5961';
  const glyphOn = theme.palette.text.secondary;
  const rail = '#4d5961';

  return (
    <Switch
      checked={dark}
      disabled={disabled}
      onChange={(_, checked) => onChange(checked)}
      slotProps={{
        input: { 'aria-label': dark ? 'Dark theme (tap for Light)' : 'Light theme (tap for Dark)' },
      }}
      sx={{
        width: WIDTH,
        height: HEIGHT,
        p: 0,
        '& .MuiSwitch-switchBase': {
          p: 0,
          top: '50%',
          transform: `translate(${MARGIN}px, -50%)`,
          '&.Mui-checked': {
            color: thumbOn,
            transform: `translate(${WIDTH - THUMB - MARGIN}px, -50%)`,
            '& .MuiSwitch-thumb': { backgroundColor: thumbOn },
            '& .MuiSwitch-thumb::before': { backgroundImage: glyph(MOON, glyphOn) },
            '& + .MuiSwitch-track': { opacity: 1, backgroundColor: rail },
          },
        },
        '& .MuiSwitch-thumb': {
          backgroundColor: thumbOff,
          width: THUMB,
          height: THUMB,
          boxSizing: 'border-box',
          border: `1px solid ${theme.palette.divider}`,
          '&::before': {
            content: "''",
            position: 'absolute',
            inset: 0,
            backgroundRepeat: 'no-repeat',
            backgroundPosition: 'center',
            backgroundImage: glyph(SUN, glyphOff),
          },
        },
        '& .MuiSwitch-track': {
          opacity: 1,
          backgroundColor: rail,
          borderRadius: HEIGHT / 2,
          boxSizing: 'border-box',
          border: `1px solid ${theme.palette.divider}`,
        },
      }}
    />
  );
}
