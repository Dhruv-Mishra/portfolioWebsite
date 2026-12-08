'use client';

import { useEffect } from 'react';
import { FINE_POINTER_QUERY } from '@/hooks/useMediaQuery';

const tiltCache = new WeakMap<HTMLElement, string>();

const TRACK_TAU_MS = 75;
const RELEASE_TAU_MS = 95;
const ANGLE_EPSILON = 0.02;
const SHEEN_EPSILON = 0.1;
const LIFT_EPSILON = 0.004;

interface Tilt3DState {
  rx: number;
  ry: number;
  gx: number;
  gy: number;
  lift: number;
  targetRx: number;
  targetRy: number;
  targetGx: number;
  targetGy: number;
  targetLift: number;
  releasing: boolean;
}

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function getElementTilt(el: HTMLElement): string {
  const cached = tiltCache.get(el);
  if (cached) return cached;

  let index = 0;
  let sibling = el.previousElementSibling;
  while (sibling) {
    index += 1;
    sibling = sibling.previousElementSibling;
  }

  const seed = `${el.tagName}:${index}:${(el.textContent ?? '').trim().slice(0, 48)}`;
  const hash = hashString(seed);
  const unit = (hash & 0xffff) / 0x10000;
  const sign = (hash & 0x10000) === 0 ? -1 : 1;
  const magnitude = 0.25 + unit * 0.55;
  const tilt = `${(sign * magnitude).toFixed(2)}deg`;
  tiltCache.set(el, tilt);
  return tilt;
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

function isMotionReduced(reducedMedia: MediaQueryList): boolean {
  const motionAttr = document.documentElement.dataset.motion;
  if (motionAttr === 'reduced') return true;
  if (motionAttr === 'full') return false;
  return reducedMedia.matches;
}

function writeTiltVars(el: HTMLElement, state: Tilt3DState): void {
  el.style.setProperty('--tilt-rx', `${state.rx.toFixed(2)}deg`);
  el.style.setProperty('--tilt-ry', `${state.ry.toFixed(2)}deg`);
  el.style.setProperty('--tilt-gx', `${state.gx.toFixed(1)}%`);
  el.style.setProperty('--tilt-gy', `${state.gy.toFixed(1)}%`);
  el.style.setProperty('--tilt-lift', state.lift.toFixed(3));
}

function resetTiltVars(el: HTMLElement): void {
  delete el.dataset.tiltActive;
  delete el.dataset.tiltSettling;
  el.style.setProperty('--tilt-rx', '0deg');
  el.style.setProperty('--tilt-ry', '0deg');
  el.style.setProperty('--tilt-gx', '50%');
  el.style.setProperty('--tilt-gy', '50%');
  el.style.setProperty('--tilt-lift', '0');
}

export default function HoverTiltController(): null {
  useEffect(() => {
    const finePointer = window.matchMedia(FINE_POINTER_QUERY);
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    const states = new Map<HTMLElement, Tilt3DState>();
    let active3dEl: HTMLElement | null = null;
    let activeRect: DOMRect | null = null;
    let activeMaxDeg = 3.5;
    let rafId = 0;
    let lastTime = performance.now();

    const step = (now: number) => {
      rafId = 0;
      const dt = Math.min(Math.max(now - lastTime, 0), 64);
      lastTime = now;
      const trackAlpha = dt > 0 ? 1 - Math.exp(-dt / TRACK_TAU_MS) : 0.25;
      const releaseAlpha = dt > 0 ? 1 - Math.exp(-dt / RELEASE_TAU_MS) : 0.2;

      let needsMoreFrames = false;

      for (const [el, state] of states) {
        if (!el.isConnected) {
          states.delete(el);
          continue;
        }

        const alpha = state.releasing ? releaseAlpha : trackAlpha;
        state.rx += (state.targetRx - state.rx) * alpha;
        state.ry += (state.targetRy - state.ry) * alpha;
        state.gx += (state.targetGx - state.gx) * alpha;
        state.gy += (state.targetGy - state.gy) * alpha;
        state.lift += (state.targetLift - state.lift) * alpha;

        const settled =
          Math.abs(state.targetRx - state.rx) < ANGLE_EPSILON &&
          Math.abs(state.targetRy - state.ry) < ANGLE_EPSILON &&
          Math.abs(state.targetGx - state.gx) < SHEEN_EPSILON &&
          Math.abs(state.targetGy - state.gy) < SHEEN_EPSILON &&
          Math.abs(state.targetLift - state.lift) < LIFT_EPSILON;

        if (settled) {
          state.rx = state.targetRx;
          state.ry = state.targetRy;
          state.gx = state.targetGx;
          state.gy = state.targetGy;
          state.lift = state.targetLift;

          if (state.releasing) {
            resetTiltVars(el);
            states.delete(el);
          } else {
            writeTiltVars(el, state);
          }
        } else {
          writeTiltVars(el, state);
          needsMoreFrames = true;
        }
      }

      if (needsMoreFrames) {
        rafId = window.requestAnimationFrame(step);
      }
    };

    const wakeLoop = () => {
      if (!rafId) {
        lastTime = performance.now();
        rafId = window.requestAnimationFrame(step);
      }
    };

    const setPointerTarget = (el: HTMLElement, clientX: number, clientY: number) => {
      if (!activeRect || activeRect.width <= 0 || activeRect.height <= 0) return;
      const state = states.get(el);
      if (!state) return;
      const nx = clamp((clientX - activeRect.left) / activeRect.width - 0.5, -0.5, 0.5);
      const ny = clamp((clientY - activeRect.top) / activeRect.height - 0.5, -0.5, 0.5);
      state.targetRx = -ny * activeMaxDeg * 2;
      state.targetRy = nx * activeMaxDeg * 2;
      state.targetGx = (nx + 0.5) * 100;
      state.targetGy = (ny + 0.5) * 100;
      wakeLoop();
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!active3dEl) return;
      setPointerTarget(active3dEl, event.clientX, event.clientY);
    };

    const releaseActive3d = () => {
      document.removeEventListener('pointermove', onPointerMove);
      if (active3dEl) {
        const el = active3dEl;
        const state = states.get(el);
        delete el.dataset.tiltActive;
        if (state) {
          state.releasing = true;
          state.targetRx = 0;
          state.targetRy = 0;
          state.targetGx = 50;
          state.targetGy = 50;
          state.targetLift = 0;
          el.dataset.tiltSettling = '1';
          wakeLoop();
        } else {
          resetTiltVars(el);
        }
      }
      active3dEl = null;
      activeRect = null;
    };

    const clearAllImmediate = () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
        rafId = 0;
      }
      document.removeEventListener('pointermove', onPointerMove);
      for (const el of states.keys()) {
        resetTiltVars(el);
      }
      states.clear();
      if (active3dEl) {
        resetTiltVars(active3dEl);
      }
      active3dEl = null;
      activeRect = null;
    };

    const engageActive3d = (el: HTMLElement, clientX: number, clientY: number) => {
      if (active3dEl === el) return;
      releaseActive3d();
      active3dEl = el;
      activeRect = el.getBoundingClientRect();
      activeMaxDeg = el.dataset.tilt3d === 'foil' ? 6 : 3.5;

      const state = states.get(el) ?? {
        rx: 0,
        ry: 0,
        gx: 50,
        gy: 50,
        lift: 0,
        targetRx: 0,
        targetRy: 0,
        targetGx: 50,
        targetGy: 50,
        targetLift: 1,
        releasing: false,
      };
      state.releasing = false;
      state.targetLift = 1;
      states.set(el, state);

      delete el.dataset.tiltSettling;
      el.dataset.tiltActive = '1';
      setPointerTarget(el, clientX, clientY);
      document.addEventListener('pointermove', onPointerMove, { passive: true });
    };

    const onPointerOver = (event: PointerEvent) => {
      // A hover effect: touch has no hover, and on touch laptops a finger would leave a card tilted.
      if (event.pointerType === 'touch' || !finePointer.matches || isMotionReduced(reducedMotion)) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const related = event.relatedTarget;
      let el = target.closest<HTMLElement>('[data-hover-tilt]');
      while (el) {
        // Ignore child-to-child moves; assign deterministic tilt once per boundary entry.
        if (!(related instanceof Node && el.contains(related))) {
          el.style.setProperty('--hover-tilt', getElementTilt(el));
        }
        el = el.parentElement?.closest<HTMLElement>('[data-hover-tilt]') ?? null;
      }

      const next3d = target.closest<HTMLElement>('[data-tilt-3d]');
      if (next3d && !(related instanceof Node && next3d.contains(related))) {
        engageActive3d(next3d, event.clientX, event.clientY);
      }
    };

    const onPointerOut = (event: PointerEvent) => {
      if (!active3dEl) return;
      const related = event.relatedTarget;
      if (related instanceof Node && active3dEl.contains(related)) return;
      releaseActive3d();
    };

    document.addEventListener('pointerover', onPointerOver, { passive: true });
    document.addEventListener('pointerout', onPointerOut, { passive: true });
    window.addEventListener('blur', clearAllImmediate);
    document.addEventListener('scroll', releaseActive3d, { capture: true, passive: true });
    return () => {
      clearAllImmediate();
      document.removeEventListener('pointerover', onPointerOver);
      document.removeEventListener('pointerout', onPointerOut);
      window.removeEventListener('blur', clearAllImmediate);
      document.removeEventListener('scroll', releaseActive3d, { capture: true });
    };
  }, []);

  return null;
}
