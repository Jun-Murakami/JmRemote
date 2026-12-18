// JmRemote design system: the Zero series look (ZeroComp / ZeroEQ / ZeroLimit / MixCompare).
//
// This mirrors `webui/src/theme/index.ts` of those products (palette, typography, shape and
// component overrides), using MixCompare's variant with Japanese font fallbacks because track
// titles and device names can be Japanese. When the products' theme changes, change it here too.

import '@fontsource/jost/400.css';
import '@fontsource/jost/600.css';
import '@fontsource/jost/700.css';
import '@fontsource/red-hat-mono/400.css';
import { createTheme } from '@mui/material/styles';
import { zeroColors } from './tokens';

export const zeroTheme = createTheme({
  palette: {
    mode: 'dark',
    primary: {
      main: zeroColors.primary,
      light: zeroColors.primaryLight,
      dark: zeroColors.primaryDark,
    },
    secondary: {
      main: zeroColors.accent,
    },
    background: {
      default: zeroColors.windowBackground,
      paper: zeroColors.panel,
    },
    text: {
      primary: zeroColors.textPrimary,
      secondary: zeroColors.textSecondary,
    },
  },
  typography: {
    // Latin glyphs from Jost, then per-glyph fallback to each OS's standard Japanese font
    // (WebKitGTK may otherwise resolve the generic family to a font without CJK glyphs).
    fontFamily: [
      '"Jost"',
      '-apple-system',
      'BlinkMacSystemFont',
      '"Segoe UI"',
      'Roboto',
      '"Helvetica Neue"',
      'Arial',
      '"Hiragino Sans"',
      '"Hiragino Kaku Gothic ProN"',
      '"Yu Gothic UI"',
      '"Yu Gothic"',
      'Meiryo',
      '"Noto Sans CJK JP"',
      '"Noto Sans JP"',
      'sans-serif',
    ].join(', '),
    h6: {
      fontSize: '1.1rem',
      fontWeight: 500,
    },
  },
  shape: {
    borderRadius: 8,
  },
  components: {
    MuiButton: {
      styleOverrides: {
        root: {
          textTransform: 'none',
          fontWeight: 500,
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: {
          backgroundImage: 'none',
        },
      },
    },
    MuiSlider: {
      styleOverrides: {
        root: {
          height: 4,
          '& .MuiSlider-thumb': {
            width: 16,
            height: 16,
            '&:hover': {
              boxShadow: '0px 0px 0px 8px rgba(79, 195, 247, 0.16)',
            },
          },
          '& .MuiSlider-rail': {
            opacity: 0.3,
          },
        },
      },
    },
  },
});
