/**
 * What holds a note up: a push pin, a strip of tape or a binder clip, marked `data-fastener="pin|tape|clip"`.
 * `release` lets go before the note flies off; `secure` takes hold again once it is back. Both are drawn like cartoon
 * props: a small wind-up, a fast stretched move, then a squash and a settle. Only transforms and opacity animate, so
 * every motion stays on the compositor. Each has its own sound, timed to these keyframes in lib/soundManager.ts.
 */
import { MOTION } from '@/lib/designTokens';
import { soundManager } from '@/lib/soundManager';

type Kind = 'pin' | 'tape' | 'clip';
interface Frames { off: Keyframe[]; on: Keyframe[] }

interface Motion {
  offMs: number;
  onMs: number;
  /** When, while letting go, the note is free to leave. */
  free: number;
  /** When, while taking hold, the fastener hits the note. */
  hit: number;
  /** Keyframes for the fastener itself (`self`) and its parts, keyed by class name. */
  parts: Record<string, Frames>;
}

const bezier = (points: readonly number[]) => `cubic-bezier(${points.join(', ')})`;
const EASE_OUT = bezier(MOTION.ease.paper);
const EASE_IN = bezier(MOTION.ease.paperIn);
const SWING = 'cubic-bezier(0.45, 0, 0.55, 1)';

const pose = (translate: string, scale: string, rotate: string, offset?: number, easing?: string): Keyframe => ({
  translate, scale, rotate, ...(offset === undefined ? {} : { offset }), ...(easing ? { easing } : {}),
});
const shadow = (translate: string, scale: string, opacity: number, offset?: number, easing?: string): Keyframe => ({
  translate, scale, opacity, ...(offset === undefined ? {} : { offset }), ...(easing ? { easing } : {}),
});

/** The stuck length of the tape, the coil's place at the end of it, and the coil's own size as it winds up. */
const tail = (stuck: number, offset: number, easing: string): Keyframe => ({ transform: `scaleX(${stuck})`, offset, easing });
const track = (stuck: number, offset: number, easing: string): Keyframe => ({ transform: `translateX(${stuck * 100}%)`, offset, easing });
const coil = (sx: number, sy: number, tilt: number, opacity: number, offset: number, easing: string): Keyframe => ({
  transform: `scale(${sx}, ${sy}) rotate(${tilt}deg)`, opacity, offset, easing,
});
const wind = (at: typeof tail): Frames => ({
  // A corner is picked at, then the strip rips back in one accelerating pull.
  off: [at(1, 0, EASE_OUT), at(.9, .2, SWING), at(.86, .3, EASE_IN), at(.06, .74, EASE_OUT), at(.06, 1, EASE_OUT)],
  // Rolled out steadily, a touch slower at the end where it is smoothed down.
  on: [at(.06, 0, SWING), at(.12, .14, SWING), at(.94, .68, EASE_OUT), at(1, .82, EASE_OUT), at(1, 1, EASE_OUT)],
});

const MOTIONS: Record<Kind, Motion> = {
  pin: {
    offMs: 520,
    onMs: 500,
    free: .4,
    hit: .56,
    parts: {
      self: {
        // Pressed in, yanked straight out with a stretch, tossed aside, and it bounces to rest on its side.
        off: [
          pose('0 0', '1', '0deg', 0, EASE_OUT),
          pose('0 .08rem', '1.16 .8', '0deg', .16, EASE_IN),
          pose('0 -1.1rem', '.86 1.3', '-4deg', .4, EASE_OUT),
          pose('.9rem -1.35rem', '1.04 1', '48deg', .58, EASE_IN),
          pose('1.6rem .3rem', '1.18 .84', '92deg', .78, EASE_OUT),
          pose('1.68rem 0', '.98 1.04', '66deg', .88, EASE_IN),
          pose('1.6rem .3rem', '1', '74deg', 1),
        ],
        // Hops up, hangs for a beat over its hole, slams home, wobbles.
        on: [
          pose('1.6rem .3rem', '1', '74deg', 0, EASE_OUT),
          pose('.5rem -1.5rem', '1.06 1.1', '18deg', .28, EASE_OUT),
          pose('0 -1.6rem', '1.08 1.1', '0deg', .42, EASE_IN),
          pose('0 .1rem', '1.34 .66', '0deg', .56, EASE_OUT),
          pose('0 -.04rem', '.9 1.14', '0deg', .7, SWING),
          pose('0 0', '1.05 .95', '0deg', .84, SWING),
          pose('0 0', '1', '0deg', 1),
        ],
      },
      // The needle shows only while the pin is out of the cork.
      'pin-needle': {
        off: [{ scale: '1 0' }, { scale: '1 0', offset: .16, easing: EASE_IN }, { scale: '1 1', offset: .38 }, { scale: '1 1' }],
        on: [{ scale: '1 1' }, { scale: '1 1', offset: .42, easing: EASE_IN }, { scale: '1 0', offset: .56 }, { scale: '1 0' }],
      },
      'pin-shadow': {
        off: [shadow('0 0', '1', 1, 0, EASE_IN), shadow('0 0', '1', 1, .16, EASE_IN), shadow('.7rem 1rem', '1.3', .35, .4), shadow('.7rem 1rem', '1.3', .35, .58, EASE_IN), shadow('0 0', '1', .9, .78), shadow('0 0', '1', .9, 1)],
        on: [shadow('0 0', '1', .9, 0, EASE_OUT), shadow('.8rem 1.1rem', '1.35', .3, .28), shadow('.8rem 1.1rem', '1.35', .3, .42, EASE_IN), shadow('0 0', '1.15', 1, .56, EASE_OUT), shadow('0 0', '1', 1, 1)],
      },
      // Three ink ticks where it hits.
      'pin-pop': {
        off: [{ opacity: 0 }, { opacity: 0 }],
        on: [{ opacity: 0, scale: '.3' }, { opacity: 0, scale: '.3', offset: .55, easing: EASE_OUT }, { opacity: 1, scale: '1', offset: .66 }, { opacity: 0, scale: '1.35', offset: .9 }, { opacity: 0, scale: '1.35' }],
      },
    },
  },
  tape: {
    offMs: 500,
    onMs: 520,
    free: .56,
    hit: .8,
    parts: {
      'tape-tail': wind(tail),
      'tape-track': wind(track),
      'tape-coil': {
        off: [coil(.1, .5, 14, 0, 0, EASE_OUT), coil(.42, .8, 6, 1, .2, SWING), coil(.36, .74, 10, 1, .3, EASE_IN), coil(1.12, .92, -10, 1, .74, EASE_OUT), coil(.94, 1.06, 5, 1, .87, SWING), coil(1, 1, -2, 1, 1, EASE_OUT)],
        on: [coil(1, 1, -2, 1, 0, SWING), coil(1.06, .94, 6, 1, .14, SWING), coil(.42, .8, -4, 1, .68, EASE_OUT), coil(.1, .5, 8, 0, .82, EASE_OUT), coil(.1, .5, 8, 0, 1, EASE_OUT)],
      },
    },
  },
  clip: {
    offMs: 380,
    onMs: 420,
    free: .45,
    hit: .6,
    parts: {
      self: {
        // Squeezed open, and it hops back off the photo.
        off: [pose('0 0', '1', '0deg', 0, EASE_OUT), pose('0 .06rem', '1.14 .84', '0deg', .22, EASE_IN), pose('0 -.55rem', '.92 1.14', '-9deg', .5, EASE_OUT), pose('0 -.12rem', '1.04 .96', '-3deg', .8, SWING), pose('0 -.16rem', '1', '-4deg', 1)],
        on: [pose('0 -.16rem', '1', '-4deg', 0, EASE_OUT), pose('0 -.6rem', '.94 1.12', '5deg', .4, EASE_IN), pose('0 .1rem', '1.2 .76', '0deg', .6, EASE_OUT), pose('0 -.03rem', '.94 1.08', '0deg', .78, SWING), pose('0 0', '1', '0deg', 1)],
      },
    },
  },
};

function motionOf(fastener: HTMLElement | null): Motion | null {
  return MOTIONS[fastener?.dataset.fastener as Kind] ?? null;
}

/** Plays one side of a fastener's motion on it and its parts. */
function play(fastener: HTMLElement, motion: Motion, side: keyof Frames): Animation[] {
  settle(fastener);
  const animations: Animation[] = [];
  for (const [part, frames] of Object.entries(motion.parts)) {
    const el = part === 'self' ? fastener : fastener.querySelector<HTMLElement>(`.${part}`);
    if (el) animations.push(el.animate(frames[side], { duration: side === 'off' ? motion.offMs : motion.onMs, fill: side === 'off' ? 'forwards' : 'none' }));
  }
  return animations;
}

const MOVED = ['transform', 'translate', 'rotate', 'scale', 'opacity'] as const;

/** Back to the resting style: no running motion and no held end state. */
function settle(fastener: HTMLElement) {
  for (const el of [fastener, ...fastener.querySelectorAll<HTMLElement>('*')]) {
    for (const animation of el.getAnimations()) animation.cancel();
    for (const property of MOVED) el.style.removeProperty(property);
  }
}

/** The fastener of a slot that is actually shown. */
export function shownFastener(slot: Element | null | undefined): HTMLElement | null {
  if (!slot) return null;
  for (const fastener of slot.querySelectorAll<HTMLElement>('[data-fastener]')) {
    if (fastener.getClientRects().length > 0) return fastener;
  }
  return null;
}

/** Lets go. Returns how long the note is still held, in ms: start its flight after that. */
export function release(fastener: HTMLElement | null, note?: HTMLElement | null): number {
  const motion = motionOf(fastener);
  if (!fastener || !motion || fastener.dataset.off !== undefined) return 0;
  fastener.dataset.off = '';
  soundManager.play(`${fastener.dataset.fastener as Kind}-off`);
  for (const animation of play(fastener, motion, 'off')) {
    // The aside pose is then held as plain style, so nothing rests on a filling animation.
    void animation.finished.then(() => {
      if (fastener.dataset.off === undefined) return;
      animation.commitStyles();
      animation.cancel();
    }).catch(() => undefined);
  }
  const held = motion.offMs * motion.free;
  // The note dips under the push, then tugs after the fastener.
  note?.animate([{ scale: '1', easing: EASE_OUT }, { scale: '.985', offset: .4, easing: EASE_IN }, { scale: '1.012', offset: .9 }, { scale: '1' }], { duration: held });
  return held;
}

/** Takes hold again. The note gives as it is hit; a clipped photo swings. Resolves at the moment of the hit. */
export function secure(fastener: HTMLElement | null, note?: HTMLElement | null): Promise<void> {
  const motion = motionOf(fastener);
  if (!fastener || !motion || fastener.dataset.off === undefined) return Promise.resolve();
  delete fastener.dataset.off;
  soundManager.play(`${fastener.dataset.fastener as Kind}-on`);
  play(fastener, motion, 'on');
  const delay = motion.onMs * motion.hit;
  if (note) {
    const swing = fastener.dataset.fastener === 'clip';
    const tilt = swing ? Number.parseFloat(getComputedStyle(note).rotate) || 0 : 0;
    note.animate(
      swing
        ? [4, -2.5, 1.2, -.4, 0].map((offset) => ({ rotate: `${tilt + offset}deg`, easing: SWING }))
        : [{ scale: '1', easing: EASE_OUT }, { scale: '1.02 .965', offset: .25, easing: SWING }, { scale: '.995 1.012', offset: .6, easing: SWING }, { scale: '1' }],
      { duration: swing ? 1000 : 300, delay },
    );
  }
  return new Promise((resolve) => setTimeout(resolve, delay));
}

/** Puts a fastener straight back without a motion (a forced close). */
export function reset(fastener: HTMLElement | null): void {
  if (!fastener) return;
  delete fastener.dataset.off;
  settle(fastener);
}
