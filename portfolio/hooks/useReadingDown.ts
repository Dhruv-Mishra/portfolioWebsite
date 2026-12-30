"use client";

import { useEffect, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { READING_TOKENS } from '@/lib/designTokens';

/** Keyed by route, so a new page shows its chrome from its first frame; useReadingDown then forgets the old page. */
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
    // A frame queued on the page just left has nothing to say about the next one.
    if (!scroller?.isConnected) return;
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
  const schedule = () => { frame ||= requestAnimationFrame(evaluate); };
  const onScroll = (event: Event) => {
    if (!(event.target instanceof HTMLElement) || !event.target.matches('[data-route-scroll-container]')) return;
    if (scroller !== event.target) {
      // Each page has its own box. Where it first reports from is where it was opened, not a distance read.
      scroller = event.target;
      lastTop = scroller.scrollTop;
    }
    schedule();
  };
  // A new size can bring the end of the page into view, but is not reading.
  const onResize = () => {
    if (!scroller) return;
    lastTop = scroller.scrollTop;
    schedule();
  };
  // Keyboard focus only: a tap focuses before it clicks, and must still find the tabs tucked.
  const onFocusIn = (event: FocusEvent) => {
    if (state.reading && event.target instanceof Element && event.target.matches('[data-reading-chrome] :focus-visible')) setReading(false);
  };

  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  document.addEventListener('focusin', onFocusIn);
  window.addEventListener('resize', onResize);
  return () => {
    document.removeEventListener('scroll', onScroll, { capture: true });
    document.removeEventListener('focusin', onFocusIn);
    window.removeEventListener('resize', onResize);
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
  useEffect(revealChrome, [pathname]);
  return useSyncExternalStore(subscribe, () => state.reading && state.path === pathname, () => false);
}
