// The value box (docs/05 "数値入力"): tapping a control's number, or holding the control, opens a
// box to type a value into. One box for the whole app, placed by the control as the plugin's
// ValueInputPopper (below it, above when there is no room) and kept inside the part of the screen
// the on-screen keyboard leaves visible. Products describe what is typed (ValueEntrySpec): the
// modes (e.g. Synth-80's 0-100 panel values beside the readout's own units) and how a text is
// applied.
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { create } from 'zustand';
import { monoFontFamily, zeroColors } from '../../design/tokens';

export interface ValueEntryMode {
  id: string;
  /** The mode switch's label ("0-100", "Hz"); unused with a single mode. */
  label: string;
  /** The value as it is now, in this mode (selected when the box opens). */
  initialText: string;
  /** A short note under the box ("0-100, whole numbers", "Hz", "-3..+3"). */
  hint?: string;
  /** The on-screen keyboard: digits only, digits and a point, or letters too (signs, labels). */
  keyboard?: 'numeric' | 'decimal' | 'text';
}

export interface ValueEntrySpec {
  /** The control's name ("VCF FREQ"). */
  title: string;
  modes: readonly ValueEntryMode[];
  /** The mode shown first (default: the first). */
  mode?: string;
  /** The person switched modes (a product may remember it). */
  onModeChange?: (id: string) => void;
  /** Reads and applies the text: null when done (the box closes), else a short message to show. */
  commit: (text: string, mode: string) => Promise<string | null> | string | null;
  /** The tapped value or the held control: the box opens next to it (else at the top). */
  anchor?: Element | null;
}

const useEntry = create<{ spec: ValueEntrySpec | null; serial: number }>(() => ({
  spec: null,
  serial: 0,
}));

let input: HTMLInputElement | null = null;

/**
 * Opens the box. From a tap, call it in the handler: the box is drawn at once and its field takes
 * the focus there, so iOS shows the keyboard. A long press opens it from a timer; the control then
 * calls focusValueEntry() when the finger lifts.
 */
export function openValueEntry(spec: ValueEntrySpec) {
  flushSync(() => useEntry.setState((s) => ({ spec, serial: s.serial + 1 })));
  focusValueEntry();
}

/** Puts the caret in the open box (from a touch's own handler, so iOS shows the keyboard). */
export function focusValueEntry() {
  if (!input) return;
  input.focus();
  input.select();
}

export function closeValueEntry() {
  useEntry.setState({ spec: null });
}

export const isValueEntryOpen = () => useEntry.getState().spec !== null;

const LONG_PRESS_MS = 450;

/**
 * Holding a control (no movement) for LONG_PRESS_MS. start() on pointer down, cancel() once it
 * moves or lifts; on firing the control stops its drag and opens the box. consumeFired() on the
 * lift tells whether this press was a long press (and focuses the box: the lift is a touch event).
 */
export function useLongPress(onLongPress: () => void) {
  const timer = useRef(0);
  const fired = useRef(false);
  const latest = useRef(onLongPress);
  latest.current = onLongPress;
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return useRef({
    start() {
      fired.current = false;
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        timer.current = 0;
        fired.current = true;
        latest.current();
      }, LONG_PRESS_MS);
    },
    cancel() {
      window.clearTimeout(timer.current);
      timer.current = 0;
    },
    consumeFired(): boolean {
      window.clearTimeout(timer.current);
      timer.current = 0;
      if (!fired.current) return false;
      fired.current = false;
      focusValueEntry();
      return true;
    },
  }).current;
}

/** Mount once (App). */
export function ValueEntryHost() {
  const spec = useEntry((s) => s.spec);
  const serial = useEntry((s) => s.serial);
  if (!spec) return null;
  return <EntryBox key={serial} spec={spec} />;
}

const MARGIN = 8;
const GAP = 6;

/**
 * Puts the box by its anchor, as the plugin's popper (placement bottom, flip to top, kept inside
 * the window): below it, above it when there is no room below, else as low as it fits. "The
 * window" is the visual viewport, the part the on-screen keyboard leaves visible.
 */
function placeBox(box: HTMLElement, anchor: Element | null | undefined) {
  const vv = window.visualViewport;
  const top0 = vv ? vv.offsetTop : 0;
  const left0 = vv ? vv.offsetLeft : 0;
  const height = vv ? vv.height : window.innerHeight;
  const width = vv ? vv.width : window.innerWidth;
  const w = box.offsetWidth;
  const h = box.offsetHeight;
  const lowest = Math.max(top0 + MARGIN, top0 + height - MARGIN - h);
  let top = top0 + MARGIN;
  let left = left0 + (width - w) / 2;
  if (anchor?.isConnected) {
    const r = anchor.getBoundingClientRect();
    left = r.left + r.width / 2 - w / 2;
    top = r.bottom + GAP;
    if (top + h > top0 + height - MARGIN) {
      const above = r.top - GAP - h;
      top = above >= top0 + MARGIN ? above : lowest;
    }
  }
  left = Math.min(
    Math.max(left, left0 + MARGIN),
    Math.max(left0 + MARGIN, left0 + width - MARGIN - w),
  );
  top = Math.min(Math.max(top, top0 + MARGIN), lowest);
  box.style.left = `${Math.round(left)}px`;
  box.style.top = `${Math.round(top)}px`;
}

const BOX_BG = '#1e1e1e';
const FIELD_BG = '#121212';
const ERROR = '#ff6e6e';

function EntryBox({ spec }: { spec: ValueEntrySpec }) {
  const [modeId, setModeId] = useState(spec.mode ?? spec.modes[0]?.id ?? '');
  const mode = spec.modes.find((m) => m.id === modeId) ?? spec.modes[0];
  const [text, setText] = useState(mode?.initialText ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const boxRef = useRef<HTMLDivElement | null>(null);

  // Placed before it is painted, and again when the keyboard comes up or the screen turns (the
  // position is written to the element: no render for it).
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const place = () => placeBox(box, spec.anchor);
    place();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', place);
    vv?.addEventListener('scroll', place);
    window.addEventListener('resize', place);
    return () => {
      vv?.removeEventListener('resize', place);
      vv?.removeEventListener('scroll', place);
      window.removeEventListener('resize', place);
    };
  }, [spec.anchor]);

  // The message line may wrap: keep the box placed.
  // biome-ignore lint/correctness/useExhaustiveDependencies: placed again when the text changes
  useLayoutEffect(() => {
    if (boxRef.current) placeBox(boxRef.current, spec.anchor);
  }, [error, modeId]);

  const switchMode = (id: string) => {
    const next = spec.modes.find((m) => m.id === id);
    if (!next || next.id === modeId) return;
    setModeId(next.id);
    setText(next.initialText);
    setError(null);
    spec.onModeChange?.(next.id);
    // The field keeps the focus (and the keyboard stays up).
    requestAnimationFrame(focusValueEntry);
  };

  const submit = async () => {
    if (busy || !mode) return;
    const t = text.trim();
    if (t === '') return;
    setBusy(true);
    const message = await spec.commit(t, mode.id);
    setBusy(false);
    if (message === null) closeValueEntry();
    else {
      setError(message);
      focusValueEntry();
    }
  };

  if (!mode) return null;
  const keyboard = mode.keyboard ?? 'text';
  return (
    <>
      {/* Tapping anywhere else closes the box (nothing is changed). */}
      <Box
        onPointerDown={closeValueEntry}
        sx={{ position: 'fixed', inset: 0, zIndex: 1400, touchAction: 'none' }}
      />
      <Paper
        ref={boxRef}
        role="dialog"
        aria-label={`${spec.title} value`}
        elevation={8}
        sx={{
          position: 'fixed',
          zIndex: 1401,
          top: 'max(12px, env(safe-area-inset-top))',
          left: MARGIN,
          width: 'min(300px, calc(100vw - 16px))',
          p: 1.25,
          bgcolor: BOX_BG,
          border: '1px solid #3a3a3a',
          borderRadius: 1.5,
        }}
      >
        <Typography
          sx={{
            fontSize: 11,
            fontWeight: 700,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            color: zeroColors.textSecondary,
            mb: 0.75,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {spec.title}
        </Typography>
        <Box
          component="form"
          onSubmit={(e: { preventDefault: () => void }) => {
            e.preventDefault();
            void submit();
          }}
          sx={{ display: 'flex', gap: 1, alignItems: 'stretch' }}
        >
          <Box
            component="input"
            ref={(el: HTMLInputElement | null) => {
              input = el;
            }}
            type="text"
            inputMode={keyboard}
            enterKeyHint="done"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            maxLength={64}
            aria-label={`${spec.title} value`}
            aria-invalid={error !== null}
            value={text}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
              setText(e.target.value);
              setError(null);
            }}
            onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => {
              if (e.key === 'Escape') closeValueEntry();
            }}
            sx={{
              flex: 1,
              minWidth: 0,
              height: 38,
              boxSizing: 'border-box',
              px: 1,
              // 16px: iOS zooms the page into a smaller field.
              fontSize: 16,
              fontFamily: monoFontFamily,
              color: zeroColors.textPrimary,
              bgcolor: FIELD_BG,
              border: `1px solid ${error ? ERROR : '#4a4a4a'}`,
              borderRadius: 1,
              outline: 'none',
              '&:focus': { borderColor: error ? ERROR : zeroColors.primary },
            }}
          />
          <Button
            type="submit"
            variant="contained"
            disabled={busy || text.trim() === ''}
            sx={{ minWidth: 56, fontWeight: 700, touchAction: 'manipulation' }}
          >
            SET
          </Button>
        </Box>
        <Box
          sx={{
            mt: 0.75,
            minHeight: 22,
            display: 'flex',
            alignItems: 'center',
            gap: 1,
          }}
        >
          <Typography
            role={error ? 'alert' : undefined}
            sx={{
              flex: 1,
              minWidth: 0,
              fontSize: 11,
              color: error ? ERROR : zeroColors.textSecondary,
            }}
          >
            {error ?? mode.hint ?? ''}
          </Typography>
          {spec.modes.length > 1 && (
            <Box
              role="radiogroup"
              aria-label="Value type"
              sx={{ display: 'flex', flexShrink: 0, border: '1px solid #4a4a4a', borderRadius: 1 }}
            >
              {spec.modes.map((m, i) => {
                const on = m.id === mode.id;
                return (
                  <Box
                    key={m.id}
                    component="button"
                    type="button"
                    role="radio"
                    aria-checked={on}
                    // Keep the field's focus (and the keyboard) while switching.
                    onPointerDown={(e: React.PointerEvent) => e.preventDefault()}
                    onClick={() => switchMode(m.id)}
                    sx={{
                      px: 1,
                      py: 0.25,
                      fontSize: 11,
                      fontWeight: 700,
                      fontFamily: 'inherit',
                      cursor: 'pointer',
                      border: 'none',
                      borderLeft: i > 0 ? '1px solid #4a4a4a' : 'none',
                      bgcolor: on ? zeroColors.primary : 'transparent',
                      color: on ? '#0b1a20' : zeroColors.textSecondary,
                      touchAction: 'manipulation',
                    }}
                  >
                    {m.label}
                  </Box>
                );
              })}
            </Box>
          )}
        </Box>
      </Paper>
    </>
  );
}
