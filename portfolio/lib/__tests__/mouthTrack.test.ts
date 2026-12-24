import { describe, expect, it } from 'vitest';
import { createMouthTrack } from '@/lib/mouthTrack';

const RATE = 24_000;
/** A steady vowel or hiss made of a few tones, as [Hz, loudness]. */
const sound = (tones: Array<[hz: number, loud: number]>, seconds = 0.5) => Float32Array.from(
  { length: RATE * seconds },
  (_, i) => tones.reduce((sum, [hz, loud]) => sum + Math.sin(i * 2 * Math.PI * hz / RATE) * loud, 0),
);
const AH = sound([[750, 0.4], [1200, 0.2], [2500, 0.05]]);
const EE = sound([[300, 0.3], [2300, 0.2]]);
const OO = sound([[320, 0.4], [800, 0.12]]);
const S = sound([[6000, 0.15], [7500, 0.12]]);
const shape = (samples: Float32Array) => {
  const track = createMouthTrack(RATE);
  track.add(samples, 0);
  return track.read(0.3)!;
};

describe('createMouthTrack', () => {
  it('tells mouth shapes apart', () => {
    const [ah, ee, oo, s] = [AH, EE, OO, S].map(shape) as [ReturnType<typeof shape>, ReturnType<typeof shape>, ReturnType<typeof shape>, ReturnType<typeof shape>];
    expect(ah.open).toBeGreaterThan(ee.open);
    expect(ah.open).toBeGreaterThan(oo.open);
    expect(ee.wide).toBeGreaterThan(oo.wide + 0.3);
    expect(s.teeth).toBeGreaterThan(0.6);
    expect(s.open).toBeLessThan(ah.open / 2);
    for (const vowel of [ah, ee, oo]) expect(vowel.teeth).toBeLessThan(0.2);
  });

  it('opens as wide for a quiet voice as for a loud one, but not for room noise', () => {
    expect(shape(AH.map((v) => v * 0.25)).open).toBeCloseTo(shape(AH).open, 1);
    expect(shape(AH.map((v) => v * 0.002)).open).toBe(0);
  });

  it('shuts the mouth between words and finishes only after the last of them', () => {
    const track = createMouthTrack(RATE);
    track.add(AH, 1);
    track.add(AH, 2);
    expect(track.read(0.5)).toMatchObject({ open: 0 });
    expect(track.read(1.3)!.open).toBeGreaterThan(0.5);
    expect(track.read(1.7)).toMatchObject({ open: 0 });
    expect(track.read(2.3)!.open).toBeGreaterThan(0.5);
    expect(track.read(2.6)).toMatchObject({ open: 0 });
    expect(track.read(2.9)).toBeNull();
  });
});
