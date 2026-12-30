"use client";

import { useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { READING_TOKENS } from '@/lib/designTokens';

/** Keyed by route, so a new page always starts with its chrome in view. */
let state = { path: '', reading: false };
const listeners = new Set<() => void>();
let detach: (() => void) | null = null;

function setReading(reading: boolean): void {
  const path = window.location.pathname;
  if (state.path === path && state.reading === reading) return;
  state = { path, reading };
  for (const listener of listeners) listener();
}

/** Brings the tabs and dock back without waiting for the visitor to scroll up. */
export const revealChrome = (): void => setReading(false);

function attach(): () => void {
  let lastTop = 0;
  let frame = 0;
  let scroller: HTMLElement | null = null;

  const evaluate = () => {
    frame = 0;
    if (!scroller) return;
    const top = scroller.scrollTop;
    const delta = top - lastTop;
    const nearEnd = top + scroller.clientHeight >= scroller.scrollHeight - READING_TOKENS.endRevealPx;
    if (top < READING_TOKENS.hideAfterPx || nearEnd) {
      setReading(false);
      lastTop = top;
    } else if (Math.abs(delta) > READING_TOKENS.scrollDeltaPx) {
      // Keyboard users keep the chrome they are on; a tapped button keeping focus should not pin it in place.
      setReading(delta > 0 && !document.querySelector('[data-reading-chrome] :focus-visible'));
      lastTop = top;
    }
  };
  const onScroll = (event: Event) => {
    if (!(event.target instanceof HTMLElement) || !event.target.matches('[data-route-scroll-container]')) return;
    scroller = event.target;
    if (!frame) frame = requestAnimationFrame(evaluate);
  };
  // Keyboard focus only: a tap focuses before it clicks, and must still find the tabs tucked.
  const onFocusIn = (event: FocusEvent) => {
    if (state.reading && event.target instanceof Element && event.target.matches('[data-reading-chrome] :focus-visible')) setReading(false);
  };

  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  document.addEventListener('focusin', onFocusIn);
  return () => {
    document.removeEventListener('scroll', onScroll, { capture: true });
    document.removeEventListener('focusin', onFocusIn);
    cancelAnimationFrame(frame);
  };
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  detach ??= attach();
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    detach?.();
    detach = null;
  };
}

/** True while the visitor reads down a page. The tabs and the phone dock share it, so they move together. */
export function useReadingDown(): boolean {
  const pathname = usePathname();
  return useSyncExternalStore(subscribe, () => state.reading && state.path === pathname, () => false);
}
