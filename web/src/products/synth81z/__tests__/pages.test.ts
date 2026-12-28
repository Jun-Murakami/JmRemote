import { describe, expect, it } from 'vitest';
import { arrangementFor, type PageArrangements, pageScale } from '../../synth80/editor/PageLayout';
import { boardGeometry } from '../editor/AlgPage';
import { ALGORITHMS } from '../editor/algorithms';
import { EDITOR_PAGES, isVoicePage, opOfPage } from '../editor/modes';
import {
  GLOBAL_LANDSCAPE,
  GLOBAL_PORTRAIT,
  LFO_LANDSCAPE,
  LFO_PORTRAIT,
  opArrangements,
} from '../editor/pages';
import { isSoloed, operatorSoloWrites, soloOperatorEnables } from '../editor/solo';
import { PANEL_OPS } from '../params';

describe('Synth81Z pages', () => {
  it('lists the pages in the panel order', () => {
    expect(EDITOR_PAGES.map((p) => p.label)).toEqual([
      'FULL',
      'ALG',
      'LFO',
      'OP1',
      'OP2',
      'OP3',
      'OP4',
      'GLOBAL',
      'EFFECT',
    ]);
    expect(opOfPage('op3')).toBe(3);
    expect(opOfPage('lfo')).toBeNull();
    expect(['alg', 'lfo', 'op1'].every((p) => isVoicePage(p as never))).toBe(true);
    expect(isVoicePage('global')).toBe(false);
    expect(isVoicePage('effect')).toBe(false);
  });

  // The page box (screen px) on a phone and a tablet, as in Synth-80's page test.
  const screens = {
    phonePortrait: [358, 620],
    phoneLandscape: [812, 262],
    tabletLandscape: [1150, 650],
    tabletPortrait: [790, 1000],
  } as const;
  const pages: Record<string, PageArrangements> = {
    LFO: { portrait: LFO_PORTRAIT, landscape: LFO_LANDSCAPE },
    OP1: opArrangements(1),
    GLOBAL: { portrait: GLOBAL_PORTRAIT, landscape: GLOBAL_LANDSCAPE },
  };

  it.each(Object.keys(pages))(
    '%s: no smaller than 0.75x anywhere, at least 1.4x on a tablet',
    (name) => {
      const at = ([w, h]: readonly [number, number]) =>
        pageScale(arrangementFor(w, h, pages[name]), w, h, 2);
      for (const size of Object.values(screens)) expect(at(size)).toBeGreaterThanOrEqual(0.75);
      expect(at(screens.tabletLandscape)).toBeGreaterThanOrEqual(1.4);
      expect(at(screens.tabletPortrait)).toBeGreaterThanOrEqual(1.4);
    },
  );

  it('an OP page: three rows in portrait, one on a phone in landscape, two on a tablet', () => {
    const op = opArrangements(2);
    const rows = (w: number, h: number) => arrangementFor(w, h, op).rows.length;
    expect(rows(358, 620)).toBe(3);
    expect(rows(812, 262)).toBe(1);
    expect(rows(1150, 650)).toBe(2);
  });
});

describe('Synth81Z ALG board', () => {
  const boards: [number, number][] = [
    [250, 520], // a small phone in portrait
    [300, 600], // a phone in portrait
    [600, 230], // a phone in landscape
    [900, 600], // a tablet in landscape
    [620, 900], // a tablet in portrait
  ];

  it('keeps every box on the board, apart, and usable', () => {
    for (const a of ALGORITHMS) {
      for (const [w, h] of boards) {
        const g = boardGeometry(a, w, h);
        const rects = PANEL_OPS.map((op) => ({ ...g.boxes[op], w: g.w, h: g.h }));
        for (const r of rects) {
          expect(r.x).toBeGreaterThanOrEqual(0);
          expect(r.y).toBeGreaterThanOrEqual(0);
          expect(r.x + r.w).toBeLessThanOrEqual(w);
          expect(r.y + r.h).toBeLessThanOrEqual(h);
        }
        for (let i = 0; i < rects.length; i++) {
          for (let j = i + 1; j < rects.length; j++) {
            const p = rects[i];
            const q = rects[j];
            const apart =
              p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y;
            expect(apart).toBe(true);
          }
        }
        // The smallest a box gets: one line of 32 px, or a narrow column 48 px wide.
        expect(Math.min(g.w, g.h)).toBeGreaterThanOrEqual(25);
        expect(g.h).toBeGreaterThanOrEqual(g.style === 'line' ? 31 : 50);
      }
    }
  });

  it('fits every algorithm on a small phone in landscape without scrolling', () => {
    // 667 x 375, and the same phone with the browser's address bar.
    for (const [w, h, minH] of [
      [470, 152, 27],
      [470, 108, 16],
    ]) {
      for (const a of ALGORITHMS) {
        const g = boardGeometry(a, w, h);
        const ys = PANEL_OPS.map((op) => g.boxes[op].y);
        // Room for OP4's feedback loop above the boxes and the carriers' outputs below them.
        expect(Math.min(...ys)).toBeGreaterThanOrEqual(10);
        expect(Math.max(...ys) + g.h + g.out).toBeLessThanOrEqual(h + 0.01);
        expect(g.h).toBeGreaterThanOrEqual(minH);
        // The rows never touch: the modulation paths show between them.
        const rows = [...new Set(ys)].sort((p, q) => p - q);
        for (let i = 1; i < rows.length; i++) {
          expect(rows[i] - rows[i - 1] - g.h).toBeGreaterThanOrEqual(7.99);
        }
      }
    }
  });

  it('keeps three boxes in a row wide and high enough for their content on a low screen', () => {
    // Algorithms 6 and 7 with the browser's address bar.
    for (const a of [ALGORITHMS[5], ALGORITHMS[6]]) {
      const g = boardGeometry(a, 470, 108);
      expect(g.style).toBe('wide');
      expect(g.w).toBeGreaterThanOrEqual(132);
      expect(g.h).toBeGreaterThanOrEqual(39.99);
    }
  });

  it('closes up the rows before it makes the boxes lower', () => {
    // Three rows fit at the full 32 px; four need lower boxes too.
    expect(boardGeometry(ALGORITHMS[1], 470, 152).h).toBeCloseTo(32);
    expect(boardGeometry(ALGORITHMS[0], 470, 152).h).toBeLessThan(32);
  });

  it('draws tall boxes in portrait and wide ones in landscape', () => {
    const alg5 = ALGORITHMS[4];
    expect(boardGeometry(alg5, 300, 600).style).toBe('tall');
    expect(boardGeometry(alg5, 900, 280).style).toBe('wide');
  });
});

describe('Synth81Z operator solo (as the plugin)', () => {
  const allOn = [true, true, true, true];

  it('solos one operator, then turns all on again', () => {
    expect(soloOperatorEnables(allOn, 2)).toEqual([false, true, false, false]);
    expect(soloOperatorEnables([false, true, false, false], 2)).toEqual(allOn);
    expect(isSoloed([false, true, false, false], 2)).toBe(true);
    expect(isSoloed(allOn, 2)).toBe(false);
  });

  it('moves the solo to another operator, turning it on first', () => {
    expect(operatorSoloWrites([false, true, false, false], 4)).toEqual([
      { op: 4, on: true },
      { op: 2, on: false },
    ]);
  });

  it('writes only the operators that change', () => {
    expect(operatorSoloWrites([true, true, false, true], 1)).toEqual([
      { op: 2, on: false },
      { op: 4, on: false },
    ]);
    // An operator that is off is turned on when soloed.
    expect(operatorSoloWrites([true, true, false, true], 3)[0]).toEqual({ op: 3, on: true });
  });
});
