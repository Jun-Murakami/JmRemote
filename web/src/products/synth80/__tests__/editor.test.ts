import { describe, expect, it } from 'vitest';
import { validate } from '../../../protocol/__tests__/protocolFixtures';
import type { ParamDescriptor } from '../../../protocol/types';
import { createDemoSnapshot } from '../demo';
import { semiNormForKnobOn } from '../editor/compound';
import { FIT_MIN_W, PANEL_MIN_W, panelScale } from '../editor/FullEditor';
import { MOD_LANDSCAPE, MOD_PORTRAIT } from '../editor/ModPage';
import { keyModeIndex, splitReadout, wholeModeCopies } from '../editor/model';
import { EDITOR_MODES } from '../editor/modes';
import { arrangementFor, type PageArrangements, pageScale } from '../editor/PageLayout';
import {
  GLOBAL_LANDSCAPE,
  GLOBAL_PORTRAIT,
  VCA_LANDSCAPE,
  VCA_PORTRAIT,
  VCA_TABLET,
  VCF_LANDSCAPE,
  VCF_PORTRAIT,
  VCO_LANDSCAPE,
  VCO_PORTRAIT,
  VCO_TABLET,
} from '../editor/pages';
import { formatEditorText } from '../editorDemo';
import { allParamIds, SECTION, slotId } from '../params';

describe('editor parameter ids', () => {
  it('lists every id once, Upper then Lower, then shared, then the effect rack', () => {
    const ids = allParamIds();
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(196);
    expect(ids[0]).toBe('UPPER_VCO_KEY_FOLLOW');
    expect(ids).toContain('LOWER_LFO2_SYNC_DIV');
    expect(ids).toContain('EFFECT_LOCK');
    expect(ids[ids.length - 1]).toBe('SLOT5_BYPASS');
    for (const id of ids) expect(id).toMatch(/^[A-Z0-9_]{1,64}$/);
  });

  it('the demo exposes exactly the plugin ids, and its snapshot is a valid Synth80State', () => {
    const snap = createDemoSnapshot();
    expect(snap.params.map((p) => (p as ParamDescriptor).id).sort()).toEqual(allParamIds().sort());
    expect(validate('Synth80State', snap.state).errors).toBe('');
  });
});

describe('readouts', () => {
  it('splits the plugin text into value and unit', () => {
    expect(splitReadout('4.0k Hz')).toEqual({ value: '4.0k', unit: 'Hz' });
    expect(splitReadout('-12.0 dB')).toEqual({ value: '-12.0', unit: 'dB' });
    expect(splitReadout('0.70')).toEqual({ value: '0.70' });
    expect(splitReadout('1/8T')).toEqual({ value: '1/8T' });
    expect(splitReadout('Split-1')).toEqual({ value: 'Split-1' });
    expect(splitReadout(undefined)).toEqual({ value: '' });
  });

  it('the demo writes them as the plugin panel does', () => {
    expect(formatEditorText('MASTER_VOLUME', 0.6)).toBe('-12.0 dB');
    expect(formatEditorText('UPPER_VCF_CUTOFF', 1)).toBe('20.0k Hz');
    expect(formatEditorText('UPPER_VCF_RESONANCE', 0.1)).toBe('0.10');
    expect(formatEditorText('KEY_MODE', 1)).toBe('Dual');
    expect(formatEditorText('UPPER_LFO1_SYNC_DIV', 11 / 21)).toBe('1/8');
  });
});

describe('Upper / Lower in step (the plugin toneMirror rules)', () => {
  const params = (values: Record<string, number>) => (id: string) =>
    values[id] === undefined
      ? undefined
      : ({
          id,
          name: id,
          kind: 'float',
          defaultNorm: 0,
          value: values[id],
          displayText: '',
        } as ParamDescriptor);

  it('switching to Whole copies only the per-section values that differ, Upper to Lower', () => {
    const get = params({
      [slotId('upper', 'OCTAVE_SHIFT')]: 0.75,
      [slotId('lower', 'OCTAVE_SHIFT')]: 0,
      [slotId('upper', 'ASSIGN_MODE')]: 0.75,
      [slotId('lower', 'ASSIGN_MODE')]: 0.75,
      [slotId('upper', 'LFO2_SYNC_DIV')]: 0.5,
      [slotId('lower', 'LFO2_SYNC_DIV')]: 0.25,
    });
    expect(wholeModeCopies({ get })).toEqual([
      { id: 'LOWER_OCTAVE_SHIFT', value: 0.75 },
      { id: 'LOWER_LFO2_SYNC_DIV', value: 0.5 },
    ]);
    expect(Object.keys(SECTION)).toHaveLength(13);
  });

  it('reads KEY MODE as its value index', () => {
    expect(keyModeIndex(0)).toBe(0);
    expect(keyModeIndex(1 / 3)).toBe(1);
    expect(keyModeIndex(1)).toBe(3);
    expect(keyModeIndex(undefined)).toBe(0);
  });
});

describe('VCO RANGE knob (the plugin vcoRange.ts)', () => {
  it('starts the semitone knob at the octave the switch was on', () => {
    // VCO-1 4' (index 3 of 5) → 4'C (semi 36 of 48)
    expect(semiNormForKnobOn(false, 3 / 4, 0.5)).toBeCloseTo(36 / 48);
    // already within that octave: kept
    expect(semiNormForKnobOn(false, 3 / 4, 38 / 48)).toBeCloseTo(38 / 48);
    // VCO-2 LOW / HI have no octave: kept
    expect(semiNormForKnobOn(true, 0, 0.3)).toBe(0.3);
    expect(semiNormForKnobOn(true, 1, 0.3)).toBe(0.3);
    // VCO-2 32' (index 1 of 7) → 32'C
    expect(semiNormForKnobOn(true, 1 / 6, 0.5)).toBe(0);
  });
});

describe('Full mode size', () => {
  it('shrinks the panel to a tablet width, keeps phones and portrait tablets at full size', () => {
    expect(PANEL_MIN_W).toBe(1240);
    expect(panelScale(1148)).toBeCloseTo(1148 / 1240); // 10.9" iPad, landscape
    expect(panelScale(1048)).toBeCloseTo(1048 / 1240); // 10.2" iPad, landscape
    expect(panelScale(FIT_MIN_W)).toBeCloseTo(0.8);
    expect(panelScale(900)).toBe(1); // a phone in landscape scrolls
    expect(panelScale(796)).toBe(1); // a tablet in portrait scrolls
    expect(panelScale(1300)).toBe(1); // wide enough: the panel stretches
    expect(panelScale(0)).toBe(1); // not measured yet
  });
});

describe('pages', () => {
  it('lists Full mode and the six pages', () => {
    expect(EDITOR_MODES.map((m) => m.label)).toEqual([
      'FULL',
      'MOD',
      'VCO',
      'VCF',
      'VCA',
      'GLOBAL',
      'EFFECT',
    ]);
  });

  // The editor area of a phone and of a 10.9" iPad (after the header), in CSS px.
  const screens = {
    phonePortrait: [358, 620],
    phoneLandscape: [812, 262],
    tabletLandscape: [1150, 650],
    tabletPortrait: [790, 1000],
  } as const;
  const pages: Record<string, PageArrangements> = {
    MOD: { portrait: MOD_PORTRAIT, landscape: MOD_LANDSCAPE },
    VCO: { portrait: VCO_PORTRAIT, landscape: VCO_LANDSCAPE, tablet: VCO_TABLET },
    VCF: { portrait: VCF_PORTRAIT, landscape: VCF_LANDSCAPE },
    VCA: { portrait: VCA_PORTRAIT, landscape: VCA_LANDSCAPE, tablet: VCA_TABLET },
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

  it('scales the MOD page up to fit the screen, at most 2x', () => {
    // A phone in portrait: limited by the width of LFO-1 + VCO MOD.
    const phone = pageScale(MOD_PORTRAIT, 358, 620, 2);
    expect(phone).toBeGreaterThan(1.3);
    expect(phone).toBeLessThan(1.5);
    // A phone in landscape: limited by the height of one row.
    const landscape = pageScale(MOD_LANDSCAPE, 812, 250, 2);
    expect(landscape).toBeCloseTo(250 / (210 + 20));
    // A tablet: capped at 2x.
    expect(pageScale(MOD_LANDSCAPE, 1150, 650, 2)).toBe(2);
    expect(pageScale(MOD_PORTRAIT, 0, 0, 2)).toBe(1);
  });

  it('VCO and VCA use two rows only on a tablet in landscape', () => {
    const vco = pages.VCO;
    expect(arrangementFor(1150, 650, vco)).toBe(VCO_TABLET);
    expect(arrangementFor(812, 262, vco)).toBe(VCO_LANDSCAPE);
    expect(arrangementFor(790, 1000, vco)).toBe(VCO_PORTRAIT);
    expect(VCO_TABLET.rows.map((r) => r.items.map((it) => it.key))).toEqual([
      ['key-follow', 'sync', 'mixer'],
      ['vco-1', 'vco-2'],
    ]);
    expect(arrangementFor(1150, 650, pages.VCF)).toBe(VCF_LANDSCAPE);
    expect(VCA_TABLET.rows.map((r) => r.items.map((it) => it.key))).toEqual([
      ['vca', 'dynamics'],
      ['env-1', 'env-2'],
    ]);
    // On a tablet the two-row arrangements draw the controls larger than one row would.
    for (const [tablet, one] of [
      [VCO_TABLET, VCO_LANDSCAPE],
      [VCA_TABLET, VCA_LANDSCAPE],
    ] as const) {
      expect(pageScale(tablet, 1150, 650, 2)).toBeGreaterThan(pageScale(one, 1150, 650, 2));
    }
  });
});
