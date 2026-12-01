"use client";

let released = false;
let release: () => void = () => undefined;
const requested = new Promise<void>((resolve) => {
  release = resolve;
});

let detachInteractionListeners: (() => void) | null = null;

/** Starts loading framer-motion's animation features. Modules that animate with `m` call it when they load. */
export function requestMotion(): void {
  if (released) return;
  released = true;
  detachInteractionListeners?.();
  detachInteractionListeners = null;
  release();
}

/**
 * The `<LazyMotion>` loader. The ~29KB gzip feature bundle waits until something asks for motion
 * or the user's first pointer/keyboard interaction, so it never competes with first paint and
 * hydration on pages that do not animate.
 */
export function loadMotionFeatures() {
  if (typeof window !== 'undefined' && !released && !detachInteractionListeners) {
    const onFirstInteraction = () => requestMotion();
    window.addEventListener('pointerdown', onFirstInteraction, { once: true, passive: true });
    window.addEventListener('keydown', onFirstInteraction, { once: true, passive: true });
    detachInteractionListeners = () => {
      window.removeEventListener('pointerdown', onFirstInteraction);
      window.removeEventListener('keydown', onFirstInteraction);
    };
  }
  return requested.then(() => import('./lazy-features')).then((mod) => mod.default);
}
