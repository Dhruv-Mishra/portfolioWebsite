"use client";

import { useEffect, useState } from 'react';
import { canWarmNoncriticalAssets } from '@/lib/networkHints';

const IDLE_FALLBACK_MS = 150;

/**
 * Prefetch policy for always-visible links:
 * - The active route is never prefetched.
 * - Hover, touch, or focus enables prefetch immediately.
 * - Automatic background prefetching waits until after `window.load` and an idle
 *   slice so it never competes with initial render/hydration, and stays off on
 *   Save-Data or slow connections.
 * Spread the result onto a next/link `Link`.
 */
export function useRoutePrefetch(active = false) {
  const [intent, setIntent] = useState(false);
  const [warmReady, setWarmReady] = useState(false);
  const showIntent = () => setIntent(true);

  useEffect(() => {
    if (active || intent || warmReady) return;
    if (typeof window === 'undefined' || !canWarmNoncriticalAssets()) return;

    let idleId: number | undefined;
    let timerId: number | undefined;
    const markReady = () => setWarmReady(true);

    const scheduleIdle = () => {
      if (typeof window.requestIdleCallback === 'function') {
        idleId = window.requestIdleCallback(markReady);
      } else {
        timerId = window.setTimeout(markReady, IDLE_FALLBACK_MS);
      }
    };

    if (document.readyState === 'complete') {
      scheduleIdle();
    } else {
      window.addEventListener('load', scheduleIdle, { once: true });
    }

    return () => {
      window.removeEventListener('load', scheduleIdle);
      if (idleId !== undefined) window.cancelIdleCallback?.(idleId);
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [active, intent, warmReady]);

  return {
    prefetch: active ? false : intent || warmReady ? null : false,
    onMouseEnter: showIntent,
    onTouchStart: showIntent,
    onFocus: showIntent,
  };
}
