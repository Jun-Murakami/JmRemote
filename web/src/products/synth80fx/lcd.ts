// Synth-80's LCD look (webui/src/components/lcd-colors.ts, webui/src/theme/surfaces.ts and the
// menu colours of its theme), so the phone matches the plugin window.

export const LCD_INK = '#1a242b';
export const LCD_FILL = '#2c3a45';
export const LCD_FILL_HOVER = '#3a4855';
export const LCD_INK_LIGHT = '#cdd5da';
export const LCD_INK_FAINT = 'rgba(26,36,43,0.55)';

export const MENU_SURFACE = '#d8dcde';
export const MENU_TEXT = '#1a2126';
export const MENU_BORDER = 'rgba(0, 0, 0, 0.28)';

/** The LCD panel the effect chain sits in. */
export const lcdPanelSx = {
  background: 'linear-gradient(180deg, #889099 0%, #6e7984 50%, #5a6470 100%)',
  borderRadius: 1,
  border: '1px solid rgba(0,0,0,0.5)',
  '& .MuiTypography-root': {
    textShadow: '0 1px 1px rgba(0,0,0,0.28)',
  },
  '& svg': {
    filter: 'drop-shadow(0 1px 1px rgba(0,0,0,0.22))',
  },
  boxShadow: 'inset 0 2px 4px rgba(0,0,0,0.55), inset 0 -1px 1px rgba(255,255,255,0.08)',
} as const;

// Synth-80 draws its brushed noise light grey and lays it over #0b0b0b with background-blend-mode
// soft-light. Some WebKit versions (iPadOS 18) skip that blend and show the grey noise as it is, so
// the faceplate turns almost white. Here the noise is already the result of that blend: the same
// turbulence, then a table that maps each value to soft-light(#0b0b0b, grey) (computed in sRGB, as
// the browser blends), so it needs no blend mode. The highlights go on top as normal layers.
const NOISE_TABLE =
  '0.032 0.0374 0.0419 0.0501 0.0594 0.0678 0.0756 0.0829 0.0898 0.0963 0.1024 0.1083 0.1139 0.1193 0.1245 0.1296 0.1344';
const BRUSHED_NOISE_SVG = encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' width='700' height='700'>
    <filter id='b' x='0' y='0' width='100%' height='100%' color-interpolation-filters='sRGB'>
      <feTurbulence type='fractalNoise' baseFrequency='0.009 0.96' numOctaves='4' seed='17' stitchTiles='stitch'/>
      <feColorMatrix type='saturate' values='0'/>
      <feComponentTransfer>
        <feFuncR type='table' tableValues='${NOISE_TABLE}'/>
        <feFuncG type='table' tableValues='${NOISE_TABLE}'/>
        <feFuncB type='table' tableValues='${NOISE_TABLE}'/>
        <feFuncA type='discrete' tableValues='1'/>
      </feComponentTransfer>
    </filter>
    <rect width='100%' height='100%' filter='url(#b)'/>
  </svg>`,
);

/** The brushed metal faceplate around the LCD. */
export const metalFaceplateSx = {
  backgroundColor: '#0b0b0b',
  backgroundImage: [
    'radial-gradient(135% 78% at 50% -8%, rgba(255,255,255,0.14) 0%, rgba(255,255,255,0.045) 34%, rgba(255,255,255,0) 64%)',
    'linear-gradient(120deg, rgba(255,255,255,0.07) 0%, rgba(255,255,255,0) 32%, rgba(255,255,255,0) 68%, rgba(255,255,255,0.05) 100%)',
    `url("data:image/svg+xml,${BRUSHED_NOISE_SVG}")`,
  ].join(', '),
  backgroundSize: 'auto, auto, 700px 700px',
  backgroundRepeat: 'no-repeat, no-repeat, repeat',
} as const;
