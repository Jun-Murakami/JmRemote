// The Full mode's scroll box (Synth-80 and Synth81Z): the plugin's panel at its window's full
// size, scrolled over with a finger on a phone, shrunk to the width on a tablet in landscape.
import Box from '@mui/material/Box';
import { type ReactNode, useEffect, useState } from 'react';
import { metalFaceplateSx, prepareBrushedNoise } from '../../synth80fx/lcd';

/**
 * A screen at least this wide (wider than any phone in landscape) shrinks the panel to its width
 * instead of scrolling sideways; narrower screens (phones, tablets in portrait) keep the full size
 * and scroll.
 */
export const TABLET_FIT_MIN_W = 992;

/** The panel's scale in a scroll box `width` px wide (1 = full size). */
export function fitScale(width: number, designWidth: number, fitMinWidth: number): number {
  return width >= fitMinWidth && width < designWidth ? width / designWidth : 1;
}

/** The element's content width. */
export function useWidth(): [(el: HTMLElement | null) => void, number] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);
  // One justified effect: observes the element's width (external system).
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      setWidth(Math.floor(entries[0]?.contentRect.width ?? 0));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [el]);
  return [setEl, width];
}

/** The element's layout height (the border box, which a CSS transform does not change). */
function useLayoutHeight(): [(el: HTMLElement | null) => void, number] {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [height, setHeight] = useState(0);
  // One justified effect: observes the element's size (external system).
  useEffect(() => {
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      const box = entries[0]?.borderBoxSize?.[0];
      setHeight(Math.ceil(box ? box.blockSize : el.offsetHeight));
    });
    ro.observe(el, { box: 'border-box' });
    return () => ro.disconnect();
  }, [el]);
  return [setEl, height];
}

export function ScaledPanel({
  designWidth,
  fitMinWidth,
  sx,
  children,
}: {
  /** The plugin window's width at full size: never narrower; wider screens stretch it. */
  designWidth: number;
  /** The narrowest scroll box that shrinks the panel instead of scrolling sideways. */
  fitMinWidth: number;
  /** The panel's own layout (padding, gaps). */
  sx?: object;
  children: ReactNode;
}) {
  // One justified effect: the faceplate's noise bitmap is drawn once (a canvas, outside React).
  useEffect(prepareBrushedNoise, []);
  const [measureBox, boxWidth] = useWidth();
  const [measurePanel, panelHeight] = useLayoutHeight();
  const scale = fitScale(boxWidth, designWidth, fitMinWidth);
  const scaled = scale < 1;
  return (
    <Box
      ref={measureBox}
      sx={{
        // Scrolls both ways on a phone; pinch-zoom stays with the page.
        flex: 1,
        minHeight: 0,
        overflow: 'auto',
        overscrollBehavior: 'contain',
        borderRadius: 1,
        bgcolor: '#0b0b0b',
      }}
    >
      {/* Scaled: this box takes the panel's on-screen size, so the scroll area matches it. */}
      <Box
        sx={
          scaled
            ? { width: designWidth * scale, height: panelHeight * scale, overflow: 'hidden' }
            : undefined
        }
      >
        <Box
          ref={measurePanel}
          sx={{
            minWidth: designWidth,
            ...(scaled && {
              width: designWidth,
              transform: `scale(${scale})`,
              transformOrigin: '0 0',
            }),
            ...(!scaled && { minHeight: '100%' }),
            color: '#e0e0e0',
            // The faceplate is painted on the panel itself, so it scrolls with the controls (the
            // browser moves the panel as one layer instead of repainting a fixed background).
            ...metalFaceplateSx,
            ...sx,
          }}
        >
          {children}
        </Box>
      </Box>
    </Box>
  );
}
