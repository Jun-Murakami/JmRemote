import { describe, expect, it } from 'vitest';
import { pickerLayout } from '../editor/AlgorithmPicker';
import {
  ALGORITHMS,
  ALL_OPS,
  algorithmIndex,
  boxOf,
  carrierPaths,
  layoutAlgorithm,
  modulationPaths,
} from '../editor/algorithms';
import { applyEgDrag, buildEgPoints, type EgValues } from '../editor/envelope';
import { OP_ROW_CENTERS, PANEL_W } from '../editor/FullEditor';
import {
  currentCandidateIndex,
  fineMaxForCoarse,
  fixedFrequencyHz,
  formatFreq,
  freqCandidates,
  parseFreqEntry,
  ratioForCoarseFine,
  resolveCoarse,
  stepCandidateIndex,
} from '../editor/frequency';
import { opzWaveformSample } from '../editor/waveforms';
import { formatSynth81zText, synth81zDemoParams } from '../editorDemo';
import { allParamIds, normOf, OP_RANGES, rawOf, VOICE_RANGES } from '../params';

function fixedFixedNearest(cands: readonly { value: number }[], target: number): number {
  return cands.reduce((a, b) => (Math.abs(b.value - target) < Math.abs(a.value - target) ? b : a))
    .value;
}

describe('algorithms (the plugin algorithmLayout.ts)', () => {
  it('places every operator once, carriers at the bottom, modulators above their targets', () => {
    for (const a of ALGORITHMS) {
      const layout = layoutAlgorithm(a);
      expect(layout.boxes.map((b) => b.op).sort()).toEqual([...ALL_OPS]);
      for (const c of a.carriers) expect(boxOf(layout, c).row).toBe(0);
      for (const m of a.modulations) {
        expect(boxOf(layout, m.from).row).toBeGreaterThan(boxOf(layout, m.to).row);
      }
    }
  });

  it('draws 1 as a stack, 5 as two stacks, 6 with OP4 over three carriers, 8 in a row', () => {
    const one = layoutAlgorithm(ALGORITHMS[0]);
    expect([one.rows, one.maxCol, boxOf(one, 4).row]).toEqual([4, 0, 3]);
    const five = layoutAlgorithm(ALGORITHMS[4]);
    expect([boxOf(five, 2).col, boxOf(five, 4).col]).toEqual([0, 1]);
    const six = layoutAlgorithm(ALGORITHMS[5]);
    expect([six.rows, boxOf(six, 4).col]).toEqual([2, 1]);
    const eight = layoutAlgorithm(ALGORITHMS[7]);
    expect([eight.rows, eight.maxCol]).toEqual([1, 3]);
  });

  it('reads ALGORITHM 0..7 from its normalized value', () => {
    expect(algorithmIndex(0)).toBe(0);
    expect(algorithmIndex(4 / 7)).toBe(4);
    expect(algorithmIndex(1)).toBe(7);
    expect(algorithmIndex(Number.NaN)).toBe(0);
  });

  it("draws a lane path per modulation and per carrier at the rows' centres", () => {
    const five = ALGORITHMS[4];
    const mods = modulationPaths(five, OP_ROW_CENTERS, 40);
    expect(mods.map((p) => p.key).sort()).toEqual(['2-1', '4-3']);
    const outs = carrierPaths(five, OP_ROW_CENTERS, 40);
    expect(outs.map((p) => p.key)).toEqual(['out-3', 'out-1']);
    expect(OP_ROW_CENTERS[0]).toBeLessThan(OP_ROW_CENTERS[3]);
    expect(PANEL_W).toBe(1388);
  });
});

describe('frequency (the plugin freqReadout.ts / freqEntry.ts)', () => {
  it('reads a typed frequency as the closest value the TX81Z can make', () => {
    const ratios = freqCandidates(false, 0);
    const at = (text: string) => {
      const i = parseFreqEntry(ratios, text);
      return i === null ? null : ratios[i].value;
    };
    expect(at('1')).toBe(1);
    expect(at('3.14')).toBeCloseTo(3.14, 2);
    expect(at('0.3')).toBe(0.5);
    expect(at('fast')).toBeNull();
    const fixed = freqCandidates(true, 0);
    const hz = (text: string) => {
      const i = parseFreqEntry(fixed, text);
      return i === null ? null : fixed[i].value;
    };
    expect(hz('440')).toBe(fixedFixedNearest(fixed, 440));
    expect(hz('440 Hz')).toBe(hz('440'));
    expect(hz('0.44k')).toBe(hz('440'));
  });

  it('reads ratios and fixed frequencies as the TX81Z shows them', () => {
    expect(ratioForCoarseFine(0, 0)).toBeCloseTo(0.5, 6);
    expect(ratioForCoarseFine(4, 0)).toBeCloseTo(1.0, 6);
    expect(ratioForCoarseFine(10, 0)).toBeCloseTo(3.0, 6);
    expect(ratioForCoarseFine(63, 0)).toBeCloseTo(25.95, 6);
    expect(ratioForCoarseFine(4, 3)).toBeCloseTo(19 / 16, 9);
    expect([fineMaxForCoarse(0), fineMaxForCoarse(4)]).toEqual([7, 15]);
    expect(fixedFrequencyHz(0, 60, 15)).toBe(255);
    expect(formatFreq(false, 0, 42, 0)).toBe('14.00');
    expect(formatFreq(true, 0, 0, 0)).toBe('8 Hz');
    expect(formatFreq(true, 3, 60, 15)).toBe('2.04 kHz');
  });

  it('steps by whole ratios, or to the next value the hardware can make', () => {
    const cands = freqCandidates(false, 0);
    const at = currentCandidateIndex(cands, { fixed: false, range: 0, coarse: 4, fine: 0 });
    expect(cands[at].value).toBeCloseTo(1, 6);
    const up = stepCandidateIndex(cands, at, 1, false, false);
    expect(cands[up].value).toBeCloseTo(2, 6);
    const down = stepCandidateIndex(cands, at, -1, false, false);
    expect(cands[down].value).toBeCloseTo(0.5, 6);
    const three = currentCandidateIndex(cands, { fixed: false, range: 0, coarse: 10, fine: 0 });
    const next = cands[stepCandidateIndex(cands, three, 1, true, false)];
    expect(next.value.toFixed(2)).toBe('3.03');
    for (let i = 1; i < cands.length; i++)
      expect(cands[i].value).toBeGreaterThan(cands[i - 1].value);
  });

  it('fixed mode steps by 16 fine steps and keeps COARSE lower bits that do not count', () => {
    const cands = freqCandidates(true, 0);
    expect(cands.map((c) => c.value)).toEqual(Array.from({ length: 248 }, (_, i) => i + 8));
    const at = currentCandidateIndex(cands, { fixed: true, range: 0, coarse: 16, fine: 0 });
    expect(cands[stepCandidateIndex(cands, at, 1, false, true)].value).toBe(80);
    expect(resolveCoarse({ value: 64, coarse: 16, fine: 0 }, true, 18)).toBe(18);
    expect(resolveCoarse({ value: 80, coarse: 20, fine: 0 }, true, 18)).toBe(20);
  });
});

describe('envelope (the plugin egShape.ts)', () => {
  const base: EgValues = {
    attackRate: 31,
    decay1Rate: 10,
    decay1Level: 8,
    decay2Rate: 0,
    releaseRate: 7,
  };

  it('draws start, peak, D1L, key off and end in time order', () => {
    const pts = buildEgPoints(base);
    expect(pts).toHaveLength(5);
    for (let i = 1; i < pts.length; i++) expect(pts[i].x).toBeGreaterThan(pts[i - 1].x);
    expect(pts[1].y).toBe(1);
    expect(pts[2].y).toBeCloseTo(8 / 15, 9);
    // D2R 0 holds D1L until key off.
    expect(pts[3].y).toBeCloseTo(8 / 15, 9);
    expect(buildEgPoints({ ...base, decay2Rate: 5 })[3].y).toBeCloseTo(4 / 15, 9);
  });

  it('a drag right slows a rate, up raises D1L; within the ranges', () => {
    const d = applyEgDrag(base, 'decay1', 0.1, -0.2);
    expect(d.decay1Rate).toBe(7);
    expect(d.decay1Level).toBe(11);
    expect(applyEgDrag(base, 'attack', -1, 0).attackRate).toBe(31);
    expect(applyEgDrag(base, 'release', 2, 0).releaseRate).toBe(1);
  });
});

describe('operator waveforms', () => {
  it('W1 is a sine, the half waves are silent in their second half', () => {
    expect(opzWaveformSample(0, 256)).toBeCloseTo(1, 3);
    expect(opzWaveformSample(0, 768)).toBeCloseTo(-1, 3);
    expect(opzWaveformSample(2, 768)).toBe(0);
    expect(opzWaveformSample(1, 768)).toBeCloseTo(-1, 3);
  });
});

describe('ranges and the demo readouts', () => {
  it('converts between hardware integers and normalized values', () => {
    expect(rawOf(OP_RANGES.RELEASE_RATE, 0)).toBe(1);
    expect(rawOf(OP_RANGES.RELEASE_RATE, 1)).toBe(15);
    expect(rawOf(VOICE_RANGES.TRANSPOSE, 0.5)).toBe(24);
    expect(normOf(OP_RANGES.FREQUENCY, 63)).toBe(1);
    expect(rawOf(OP_RANGES.DETUNE, undefined)).toBe(0);
  });

  it('writes the readouts as the plugin panel does', () => {
    expect(formatSynth81zText('OP1_FIXED_FREQUENCY_RANGE', 0)).toBe('255Hz');
    expect(formatSynth81zText('OP2_DETUNE', 1)).toBe('+3');
    expect(formatSynth81zText('OP2_DETUNE', 0.5)).toBe('0');
    expect(formatSynth81zText('OP3_EG_SHIFT', 1)).toBe('12dB');
    expect(formatSynth81zText('ALGORITHM', 0)).toBe('1');
    expect(formatSynth81zText('TRANSPOSE', 0)).toBe('-24');
    expect(formatSynth81zText('SUSTAIN', 1)).toBe('Sustain');
    expect(formatSynth81zText('MASTER_VOLUME', 0)).toBe('-30.0 dB');
    expect(formatSynth81zText('PATCH_VOLUME', 0.5)).toBe('+0.0 dB');
    expect(formatSynth81zText('MASTER_TUNE', 1)).toBe('+63');
    expect(formatSynth81zText('POLYPHONY', 1)).toBe('32');
  });

  it("the demo lists exactly the plugin's parameters, in its order", () => {
    expect(synth81zDemoParams().map((p) => p.id)).toEqual(allParamIds());
  });

  it('the algorithm picker fits the screen without scrolling', () => {
    // Paper margin + padding + border, the caption, tile padding / label: see AlgorithmPicker.
    for (const [w, h] of [
      [375, 667],
      [390, 844],
      [844, 390],
      [667, 375],
      [1180, 820],
      [820, 1180],
    ]) {
      const { cols, diagram } = pickerLayout(w, h);
      const rows = 8 / cols;
      const width = 50 + cols * (diagram + 14) + (cols - 1) * 8;
      const height = 50 + 24 + rows * (diagram + 36) + (rows - 1) * 8;
      expect(width).toBeLessThanOrEqual(w);
      expect(height).toBeLessThanOrEqual(h);
      expect(diagram).toBeGreaterThanOrEqual(60);
    }
  });
});
