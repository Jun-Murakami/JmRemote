import { useRef, useState } from 'react';

/** An element's size (a callback ref plus the last measured width and height). */
export function useElementSize(): [(el: HTMLElement | null) => void, { w: number; h: number }] {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const ro = useRef<ResizeObserver | null>(null);
  const measure = (el: HTMLElement | null) => {
    ro.current?.disconnect();
    ro.current = null;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (!rect) return;
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      setSize((cur) => (cur.w === w && cur.h === h ? cur : { w, h }));
    });
    observer.observe(el);
    ro.current = observer;
  };
  return [measure, size];
}
