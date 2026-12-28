// @vitest-environment jsdom
//
// The pages inside a plugin's screen: the new page slides over the old one, which stays (dimmed,
// taking no touch) until it is covered; where nothing slides the page just changes.

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PageSlide } from '../components/PageSlide';

let container: HTMLDivElement;
let root: Root;

/** The slides started, in order. */
let slides: { el: Element; play: () => void; finish: () => void; cancelled: boolean }[];

function mockAnimations() {
  slides = [];
  Element.prototype.animate = function (this: Element) {
    const slide = {
      onfinish: null as (() => void) | null,
      pause: vi.fn(),
      play: vi.fn(),
      cancel: () => {
        entry.cancelled = true;
      },
    };
    const entry = {
      el: this,
      play: slide.play,
      finish: () => slide.onfinish?.(),
      cancelled: false,
    };
    slides.push(entry);
    return slide as unknown as Animation;
  };
}

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  mockAnimations();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  Reflect.deleteProperty(Element.prototype, 'animate');
  Reflect.deleteProperty(window, 'matchMedia');
  delete document.documentElement.dataset.screen;
});

const show = (page: string, extra = '') =>
  act(() => root.render(<PageSlide page={page}>{(p) => <i>{p + extra}</i>}</PageSlide>));
const pages = () => [...container.querySelectorAll('i')].map((e) => e.textContent);
const layerOf = (page: string) =>
  [...container.querySelectorAll('i')].find((e) => e.textContent === page)?.parentElement
    ?.parentElement as HTMLElement;

describe('PageSlide', () => {
  it('slides the new page over the old one, then drops the old one', async () => {
    show('vco');
    expect(slides).toHaveLength(0);

    show('vcf');
    expect(pages()).toEqual(['vco', 'vcf']);
    expect(slides).toHaveLength(1);
    expect(slides[0].el).toBe(layerOf('vcf'));
    expect(layerOf('vco').hasAttribute('inert')).toBe(true);
    expect(layerOf('vcf').hasAttribute('inert')).toBe(false);
    expect(layerOf('vcf').style.boxShadow).not.toBe('');
    // It waits until the page has drawn.
    expect(slides[0].play).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(slides[0].play).toHaveBeenCalledTimes(1));

    // Both stay live while they are there.
    show('vcf', ' lower');
    expect(pages()).toEqual(['vco lower', 'vcf lower']);

    const arrived = layerOf('vcf lower');
    act(() => slides[0].finish());
    expect(pages()).toEqual(['vcf lower']);
    expect(layerOf('vcf lower')).toBe(arrived);
    expect(arrived.style.boxShadow).toBe('');
    expect(slides).toHaveLength(1);
  });

  it('takes the next page while one is still sliding, also back to the one before', () => {
    show('vco');
    show('vcf');
    show('vco');
    expect(pages()).toEqual(['vco', 'vcf', 'vco']);
    act(() => slides[0].finish());
    expect(pages()).toEqual(['vcf', 'vco']);
    act(() => slides[1].finish());
    expect(pages()).toEqual(['vco']);

    // The one on top may arrive first.
    show('vca');
    show('mod');
    act(() => slides[3].finish());
    expect(pages()).toEqual(['mod']);
    expect(slides[2].cancelled).toBe(true);
  });

  it('just changes the page while the screen slides, with "reduce motion", or without animations', () => {
    show('full');
    document.documentElement.dataset.screen = 'forward';
    show('mixer');
    expect(pages()).toEqual(['mixer']);
    delete document.documentElement.dataset.screen;

    window.matchMedia = vi.fn(() => ({ matches: true })) as unknown as typeof window.matchMedia;
    show('option');
    expect(pages()).toEqual(['option']);
    Reflect.deleteProperty(window, 'matchMedia');
    expect(slides).toHaveLength(0);

    Reflect.deleteProperty(Element.prototype, 'animate');
    show('effect');
    expect(pages()).toEqual(['effect']);
  });
});
