// The phone page itself never scrolls (every screen is laid out in the viewport; lists and panels
// scroll inside it). iOS Safari can still leave the document, the body or #root scrolled after a
// rotation, especially while switching screens (the old screen briefly taller than the new
// viewport): with overflow hidden there is then no way back and the header with Back is out of
// sight. index.css pins the body and clips #root; this puts any scroll left over back to the top.

// Not every engine has each of them (jsdom has no scrollingElement).
const scrolled = (el: Element | null | undefined): el is Element =>
  el instanceof Element && (el.scrollTop !== 0 || el.scrollLeft !== 0);

/** Puts the document, the body and #root back at the top (a no-op when nothing moved). */
export function resetPageScroll(): void {
  for (const el of [
    document.scrollingElement,
    document.documentElement,
    document.body,
    document.getElementById('root'),
  ]) {
    if (scrolled(el)) {
      el.scrollTop = 0;
      el.scrollLeft = 0;
    }
  }
  if (window.scrollX !== 0 || window.scrollY !== 0) window.scrollTo(0, 0);
}

/**
 * Resets the page's scroll after every rotation and resize: at once, on the next frame and once
 * iOS has settled the new viewport (it moves the page late, after its rotation animation).
 */
export function keepPageInPlace(): void {
  const soon = () => {
    resetPageScroll();
    window.requestAnimationFrame(resetPageScroll);
    window.setTimeout(resetPageScroll, 450);
  };
  window.addEventListener('resize', soon);
  window.addEventListener('orientationchange', soon);
  window.addEventListener('pageshow', soon);
}
