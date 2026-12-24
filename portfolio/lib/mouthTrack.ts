/** The shape of a talking mouth at one instant; every value runs 0–1. */
export interface MouthShape {
  /** How far the jaw has dropped. */
  open: number;
  /** Rounded "oo" at 0, stretched "ee" at 1. */
  wide: number;
  /** Teeth together, as in "s" and "f". */
  teeth: number;
}

export interface MouthTrack {
  /** Adds speech that will be heard from `startAt`, in seconds on the audio clock. */
  add(samples: Float32Array, startAt: number): void;
  /** The mouth at `time`, or null once there is nothing left to say. */
  read(time: number): MouthShape | null;
  clear(): void;
}

const HOP_S = 0.01;
const FIELDS = 3;
/** Speech falls quiet between words without ending. Across a gap this short he keeps talking with his mouth closed. */
const PAUSE_S = 0.25;
/** The loudest recent moment counts as fully open, but never anything quieter than this. */
const QUIETEST_PEAK = 0.06;
const PEAK_DECAY = 0.998;
const SILENCE = 0.006;
/** "ee" is bright and "oo" is dark, but every voice has its own middle, so it is learned as he talks. */
const TYPICAL_TILT = -1.5;
const TILT_LEARNING = 0.004;
const CLOSED: MouthShape = { open: 0, wide: 0.5, teeth: 0 };

/** Vowels differ by where their energy sits, so four bands are enough to tell "ah", "ee", "oo" and "s" apart. */
const BANDS = [
  { hz: 320, q: 1 },
  { hz: 850, q: 1.1 },
  { hz: 2300, q: 1.2 },
  { hz: 6200, q: 0.9 },
] as const;

class BandMeter {
  private readonly b: number;
  private readonly a1: number;
  private readonly a2: number;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;

  constructor(hz: number, q: number, rate: number) {
    const w = (2 * Math.PI * hz) / rate;
    const alpha = Math.sin(w) / (2 * q);
    this.b = alpha / (1 + alpha);
    this.a1 = (-2 * Math.cos(w)) / (1 + alpha);
    this.a2 = (1 - alpha) / (1 + alpha);
  }

  rms(samples: Float32Array, from: number, to: number): number {
    let sum = 0;
    for (let i = from; i < to; i++) {
      const x = samples[i]!;
      const y = this.b * (x - this.x2) - this.a1 * this.y1 - this.a2 * this.y2;
      this.x2 = this.x1;
      this.x1 = x;
      this.y2 = this.y1;
      this.y1 = y;
      sum += y * y;
    }
    return Math.sqrt(sum / (to - from));
  }
}

const unit = (value: number) => Math.min(1, Math.max(0, value));

/** Reads mouth shapes out of PCM as it is scheduled, so they can be looked up by the time each sound is heard. */
export function createMouthTrack(rate: number): MouthTrack {
  const bands = BANDS.map(({ hz, q }) => new BandMeter(hz, q, rate));
  const hop = Math.round(rate * HOP_S);
  let segments: Array<{ start: number; end: number; shapes: Float32Array }> = [];
  let peak = QUIETEST_PEAK;
  let usualTilt = TYPICAL_TILT;

  const shapeAt = (shapes: Float32Array, position: number): MouthShape => {
    const last = shapes.length / FIELDS - 1;
    const index = Math.min(last, Math.max(0, Math.floor(position)));
    const next = Math.min(last, index + 1);
    const mix = unit(position - index);
    const field = (k: number) => shapes[index * FIELDS + k]! * (1 - mix) + shapes[next * FIELDS + k]! * mix;
    return { open: field(0), wide: field(1), teeth: field(2) };
  };

  return {
    add(samples, startAt) {
      const count = Math.ceil(samples.length / hop);
      if (count === 0) return;
      const shapes = new Float32Array(count * FIELDS);
      for (let i = 0; i < count; i++) {
        const [low, mid, front, hiss] = bands.map((band) => band.rms(samples, i * hop, Math.min(samples.length, (i + 1) * hop))) as [number, number, number, number];
        const voiced = low + mid + front;
        const loud = voiced + hiss;
        peak = Math.max(QUIETEST_PEAK, loud, peak * PEAK_DECAY);
        if (loud < SILENCE) {
          shapes.set([0, 0.5, 0], i * FIELDS);
          continue;
        }
        const teeth = unit((hiss / loud - 0.3) * 2.6);
        const jaw = (0.4 + 0.85 * mid / (low + mid + 1e-6)) * (loud / peak) ** 0.65;
        const tilt = Math.log((front + 1e-4) / (mid + low * 0.5 + 1e-4));
        if (teeth < 0.2) usualTilt += (tilt - usualTilt) * TILT_LEARNING;
        shapes.set([unit(jaw * (1 - teeth * 0.75)), unit(0.5 + (tilt - usualTilt) * 0.4), teeth], i * FIELDS);
      }
      segments.push({ start: startAt, end: startAt + samples.length / rate, shapes });
    },
    read(time) {
      while (segments.length > 0 && segments[0]!.end + (segments.length === 1 ? PAUSE_S : 0) <= time) segments.shift();
      const segment = segments[0];
      if (!segment) return null;
      if (time < segment.start || time >= segment.end) return CLOSED;
      return shapeAt(segment.shapes, (time - segment.start) / HOP_S - 0.5);
    },
    clear() {
      segments = [];
    },
  };
}
