import { styled } from '@mui/material/styles';
import { monoFontFamily } from '../../design';

// The look of the plugins' preset browser (webui/src/components/PresetBrowser.tsx, the same in
// Synth-80 and Synth81Z): its dark surfaces, the accent, the star and tag colours, and its chips,
// pills, segment, side buttons and rows, with taller touch targets on a phone. The accent and the
// star / tag colours are each product's own (Synth-80: light blue and orange; Synth81Z: the TX81Z
// red and amber); they are CSS variables set by `browserThemeSx` on the screen and its drawers.

export const SURFACE = '#22272a';
export const SURFACE_SIDE = '#1e2225';
export const SURFACE_STATUS = '#1c2023';
export const LINE = 'rgba(255, 255, 255, 0.09)';
export const TEXT = '#e0e0e0';
export const TEXT_SOFT = '#d6dcdf';
export const TEXT_MUTED = '#8c979d';
export const TEXT_FAINT = '#6f7a80';
export const MONO = monoFontFamily;

export interface BrowserTheme {
  /** Fills (a pressed chip, the badge). */
  accent: string;
  /** The accent as a line or text on the dark surface. */
  accentLine: string;
  /** Text on an accent fill. */
  accentInk: string;
  /** The accent fill as "r, g, b" for translucent fills. */
  accentRgb: string;
  star: string;
  tagText: string;
  tagKey: string;
  /** Text on a star-coloured fill (a pressed tag chip). */
  tagInk: string;
  /** The tag colour as "r, g, b" for translucent lines. */
  tagRgb: string;
}

export const SYNTH80_BROWSER_THEME: BrowserTheme = {
  accent: '#4fc3f7',
  accentLine: '#4fc3f7',
  accentInk: '#0d1b22',
  accentRgb: '79, 195, 247',
  star: '#ff5a00',
  tagText: '#ffb38a',
  tagKey: '#ff8a4c',
  tagInk: '#1a0d05',
  tagRgb: '255, 138, 76',
};

/** The CSS variables of a theme, for the sx of the screen's root and of its drawers' paper. */
export function browserThemeSx(theme: BrowserTheme): Record<string, string> {
  return {
    '--pb-accent': theme.accent,
    '--pb-accent-line': theme.accentLine,
    '--pb-accent-ink': theme.accentInk,
    '--pb-accent-rgb': theme.accentRgb,
    '--pb-star': theme.star,
    '--pb-tag-text': theme.tagText,
    '--pb-tag-key': theme.tagKey,
    '--pb-tag-ink': theme.tagInk,
    '--pb-tag-rgb': theme.tagRgb,
  };
}

export const ACCENT = 'var(--pb-accent)';
export const ACCENT_LINE = 'var(--pb-accent-line)';
export const ACCENT_INK = 'var(--pb-accent-ink)';
export const accentFill = (alpha: number) => `rgba(var(--pb-accent-rgb), ${alpha})`;
export const STAR = 'var(--pb-star)';
export const TAG_TEXT = 'var(--pb-tag-text)';
export const TAG_KEY = 'var(--pb-tag-key)';
export const TAG_INK = 'var(--pb-tag-ink)';
export const tagLine = (alpha: number) => `rgba(var(--pb-tag-rgb), ${alpha})`;

export const Chip = styled('button')({
  height: 30,
  padding: '0 10px',
  borderRadius: 15,
  border: '1px solid rgba(255, 255, 255, 0.2)',
  background: 'transparent',
  color: TEXT_SOFT,
  fontFamily: 'inherit',
  fontSize: 13,
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
  flexShrink: 0,
  touchAction: 'manipulation',
  '@media (hover: hover)': { '&:hover': { background: 'rgba(255, 255, 255, 0.07)' } },
  '&:focus-visible': { outline: `2px solid ${ACCENT_LINE}`, outlineOffset: 1 },
  '& .count': { fontFamily: MONO, fontSize: 11, color: TEXT_MUTED },
  '&[data-dim="true"]': { opacity: 0.35 },
  '&[aria-pressed="true"]': {
    background: ACCENT,
    borderColor: ACCENT,
    color: ACCENT_INK,
    opacity: 1,
  },
  '&[aria-pressed="true"] .count': { color: ACCENT_INK },
  '&[data-variant="tag"]': { borderColor: tagLine(0.45) },
  '&[data-variant="tag"][aria-pressed="true"]': {
    background: STAR,
    borderColor: STAR,
    color: TAG_INK,
  },
  '&:disabled': { opacity: 0.35, cursor: 'default' },
});

export const Pill = styled('button')({
  height: 32,
  padding: '0 12px',
  borderRadius: 6,
  border: '1px solid rgba(255, 255, 255, 0.22)',
  background: 'transparent',
  display: 'inline-flex',
  alignItems: 'center',
  gap: 7,
  fontFamily: 'inherit',
  fontSize: 13,
  color: TEXT,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
  flexShrink: 0,
  minWidth: 0,
  touchAction: 'manipulation',
  '@media (hover: hover)': { '&:hover': { background: 'rgba(255, 255, 255, 0.07)' } },
  '&:disabled': { opacity: 0.35, cursor: 'default', background: 'transparent' },
  '&:focus-visible': { outline: `2px solid ${ACCENT_LINE}`, outlineOffset: 1 },
  '&[aria-pressed="true"]': {
    borderColor: ACCENT_LINE,
    color: ACCENT_LINE,
    background: accentFill(0.12),
  },
  '& .badge': {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    background: ACCENT,
    color: ACCENT_INK,
    fontFamily: MONO,
    fontSize: 11,
    fontWeight: 700,
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '0 5px',
  },
  '& .soft': { color: TEXT_MUTED, overflow: 'hidden', textOverflow: 'ellipsis' },
});

/** The LOAD TO choice (PATCH / UPPER / LOWER). */
const SEGMENT_LINE = 'rgba(255, 255, 255, 0.2)';
/** A compact LOAD TO button: the widest label (LOWER, ≈ 31 px at 8 px) plus about 4 px a side. */
const COMPACT_SEGMENT_W = 40;
export const Segment = styled('div')({
  display: 'inline-flex',
  flexShrink: 0,
  border: `1px solid ${SEGMENT_LINE}`,
  borderRadius: 7,
  overflow: 'hidden',
  '& button': {
    height: 30,
    padding: '0 12px',
    border: 0,
    background: 'transparent',
    color: '#c4ccd0',
    fontFamily: 'inherit',
    fontSize: 11,
    fontWeight: 600,
    letterSpacing: '0.1em',
    cursor: 'pointer',
    touchAction: 'manipulation',
  },
  '& button + button': { borderLeft: `1px solid ${SEGMENT_LINE}` },
  '& button[aria-pressed="true"]': { background: SEGMENT_LINE, color: '#ffffff' },
  // Compact (the tablet's MODE row): smaller labels in fixed-width buttons, the label centred.
  '&[data-compact] button': {
    width: COMPACT_SEGMENT_W,
    padding: 0,
    fontSize: 8,
    letterSpacing: '0.08em',
    // The letter spacing also follows the last letter; balance it so the label is centred.
    textIndent: '0.08em',
    whiteSpace: 'nowrap',
  },
  '& button:focus-visible': { outline: `2px solid ${ACCENT_LINE}`, outlineOffset: -2 },
});

export const SideButton = styled('button')({
  flex: '1 1 auto',
  minWidth: 0,
  height: 34,
  border: 0,
  borderRadius: 6,
  background: 'transparent',
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  fontFamily: 'inherit',
  fontSize: 13.5,
  color: TEXT_SOFT,
  cursor: 'pointer',
  textAlign: 'left',
  padding: '0 8px',
  touchAction: 'manipulation',
  '@media (hover: hover)': { '&:hover': { background: 'rgba(255, 255, 255, 0.06)' } },
  '&:focus-visible': { outline: `2px solid ${ACCENT_LINE}`, outlineOffset: -2 },
  '&[aria-pressed="true"]': { background: accentFill(0.22), color: '#ffffff' },
  '&[data-dim="true"]': { opacity: 0.38 },
  '& svg': { fontSize: 17, flexShrink: 0 },
  '& .label': { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  '& .count': { marginLeft: 'auto', fontFamily: MONO, fontSize: 11, color: TEXT_MUTED },
});

export const Caret = styled('button')({
  width: 28,
  height: 34,
  border: 0,
  background: 'transparent',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  color: TEXT_MUTED,
  padding: 0,
  flexShrink: 0,
  touchAction: 'manipulation',
  '& svg': { fontSize: 18, transition: 'transform 120ms ease' },
  '&[aria-expanded="true"] svg': { transform: 'rotate(90deg)' },
});

/** A preset row. `data-size="touch"` on a phone (taller, wider star). */
/** Where a touch row's name starts; the phone's group headings line up with it. */
export const TOUCH_NAME_INSET = 10;

export const Row = styled('div')({
  display: 'flex',
  alignItems: 'center',
  height: 22,
  borderRadius: 4,
  cursor: 'pointer',
  userSelect: 'none',
  WebkitUserSelect: 'none',
  WebkitTouchCallout: 'none',
  touchAction: 'manipulation',
  '@media (hover: hover)': { '&:hover': { background: 'rgba(255, 255, 255, 0.06)' } },
  '&[data-current="true"]': { background: accentFill(0.14) },
  '&[aria-selected="true"]': { background: accentFill(0.3) },
  '& .name': {
    flex: '1 1 auto',
    minWidth: 0,
    padding: '0 4px 0 6px',
    fontSize: 13,
    color: TEXT,
    whiteSpace: 'nowrap',
    // A long name or `.where` ends in "…" before the mark and the star.
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  },
  '& .prefix': { color: '#7d888e' },
  '& .where': { marginLeft: 7, fontSize: 11, color: TEXT_FAINT },
  '& .tags': { fontSize: 10, color: TAG_TEXT, marginRight: 4, flexShrink: 0, whiteSpace: 'nowrap' },
  '& .mode': {
    fontSize: 9.5,
    letterSpacing: '0.06em',
    fontWeight: 600,
    color: '#a0a8ad',
    border: '1px solid rgba(255, 255, 255, 0.25)',
    borderRadius: 3,
    padding: '0 3px',
    lineHeight: '13px',
    marginRight: 3,
    flexShrink: 0,
  },
  '& .star': {
    width: 22,
    height: 22,
    border: 0,
    background: 'none',
    padding: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    cursor: 'pointer',
    color: TEXT_MUTED,
    opacity: 0.55,
    flexShrink: 0,
  },
  '& .star svg': { fontSize: 14 },
  '& .star[aria-pressed="true"]': { color: STAR, opacity: 1 },
  '& .tone': {
    width: 22,
    height: 20,
    border: '1px solid rgba(255, 255, 255, 0.3)',
    borderRadius: 3,
    background: 'transparent',
    fontFamily: 'inherit',
    fontSize: 10,
    fontWeight: 600,
    padding: 0,
    marginRight: 3,
    cursor: 'pointer',
    color: TEXT_SOFT,
    flexShrink: 0,
  },
  '&[data-size="touch"]': {
    height: 44,
    '& .name': {
      fontSize: 15,
      padding: `0 6px 0 ${TOUCH_NAME_INSET}px`,
    },
    '& .where': { fontSize: 12 },
    '& .mode': { fontSize: 10.5, lineHeight: '15px', padding: '0 4px', marginRight: 4 },
    '& .star': { width: 44, height: 44 },
    '& .star svg': { fontSize: 20 },
    '& .tone': { width: 38, height: 32, fontSize: 12, marginRight: 4 },
  },
});

/** A source's heading in the list. */
export const GroupHeading = styled('div')({
  display: 'flex',
  alignItems: 'baseline',
  gap: 8,
  padding: '10px 6px 5px',
  lineHeight: '18px',
  borderBottom: `1px solid ${LINE}`,
  '& .title': {
    fontSize: 12.5,
    fontWeight: 600,
    letterSpacing: '0.02em',
    color: '#a8b2b7',
    whiteSpace: 'nowrap',
  },
  '& .count': { fontFamily: MONO, fontSize: 11, color: TEXT_FAINT },
});

export const SearchInput = styled('input')({
  width: '100%',
  height: 36,
  boxSizing: 'border-box',
  borderRadius: 7,
  border: '1px solid rgba(255, 255, 255, 0.16)',
  background: '#15191b',
  padding: '0 34px 0 34px',
  fontFamily: 'inherit',
  // 16 px: iOS Safari zooms into smaller inputs.
  fontSize: 16,
  color: TEXT,
  outline: 'none',
  '&:focus': { borderColor: ACCENT_LINE },
  '&::placeholder': { color: TEXT_FAINT },
  '&::-webkit-search-cancel-button': { display: 'none' },
});

/** "TAG:" / "MODE:" before a row of chips. */
export const Caption = styled('span')({
  flexShrink: 0,
  fontSize: 10.5,
  fontWeight: 600,
  letterSpacing: '0.12em',
  color: TEXT_MUTED,
});
