// The OPZ's 8 operator waveforms (W1..W8) as the plugin's picker draws them (Synth81Z webui
// components/tx81z/opzWaveform.ts): a sine, its square, and their half / double-speed variants.

const LENGTH = 1024;
const HALF = LENGTH / 2;

function baseSample(index: number, squared: boolean): number {
  const i = index & (LENGTH - 1);
  const sign = (i & HALF) !== 0 ? -1 : 1;
  const magnitude = Math.sin((Math.PI * ((i & (HALF - 1)) + 0.5)) / HALF);
  return sign * (squared ? magnitude * magnitude : magnitude);
}

/** One sample (-1..1) of waveform `wave` (0 = W1) at `index` of 1024. */
export function opzWaveformSample(wave: number, index: number): number {
  const i = index & (LENGTH - 1);
  const secondHalf = (i & HALF) !== 0;
  switch (wave) {
    case 0:
      return baseSample(i, false);
    case 1:
      return baseSample(i, true);
    case 2:
      return secondHalf ? 0 : baseSample(i, false);
    case 3:
      return secondHalf ? 0 : baseSample(i, true);
    case 4:
      return secondHalf ? 0 : baseSample(i * 2, false);
    case 5:
      return secondHalf ? 0 : baseSample(i * 2, true);
    case 6:
      return secondHalf ? 0 : baseSample((i * 2) & 0x1ff, false);
    case 7:
      return secondHalf ? 0 : baseSample((i * 2) & 0x1ff, true);
    default:
      return 0;
  }
}

/** An SVG path of one cycle in a `width` × `height` box (the squared waves drawn a bit fuller). */
export function opzWaveformPath(wave: number, width: number, height: number, points = 64): string {
  const midY = height / 2;
  const amp = height / 2 - 0.5;
  const step = LENGTH / points;
  const fuller = wave % 2 === 1;
  let d = '';
  for (let p = 0; p <= points; p++) {
    const raw = opzWaveformSample(wave, Math.min(LENGTH - 1, Math.round(p * step)));
    const value = fuller ? Math.sign(raw) * (1 - Math.sqrt(Math.max(0, 1 - Math.abs(raw)))) : raw;
    d += `${p === 0 ? 'M' : 'L'} ${((p / points) * width).toFixed(2)} ${(midY - value * amp).toFixed(2)} `;
  }
  return d.trim();
}
