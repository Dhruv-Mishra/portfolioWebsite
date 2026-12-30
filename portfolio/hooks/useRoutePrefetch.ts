"use client";

import { useCallback, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { canWarmRoutes } from '@/lib/networkHints';

const IDLE_FALLBACK_MS = 150;

/** Tabs warmed once the page is idle. Notes and Chat (the largest bundle) wait until the rest has settled. */
const IDLE_ROUTE_DELAY_MS: Readonly<Record<string, number>> = { '/': 0, '/projects': 0, '/notes': 3500, '/about': 0, '/chat': 3500 };

/** Warm primary pages after load on fast networks. Other links wait for intent. */
export function useRoutePrefetch(href: string, active = false) {
  const router = useRouter();
  const prefetchedHrefRef = useRef<string | null>(null);

  const triggerPrefetch = useCallback(() => {
    if (active || !href || prefetchedHrefRef.current === href || !canWarmRoutes()) return;
    prefetchedHrefRef.current = href;
    router.prefetch(href);
  }, [active, href, router]);

  useEffect(() => {
    const delay = IDLE_ROUTE_DELAY_MS[href];
    if (active || delay === undefined || !canWarmRoutes()) return;

    let idleId: number | undefined;
    let timerId: number | undefined;

    const scheduleIdle = () => {
      if (delay > 0) {
        timerId = window.setTimeout(triggerPrefetch, delay);
      } else if (typeof window.requestIdleCallback === 'function') {
        idleId = window.requestIdleCallback(triggerPrefetch);
      } else {
        timerId = window.setTimeout(triggerPrefetch, IDLE_FALLBACK_MS);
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
  }, [active, href, triggerPrefetch]);

  return {
    prefetch: false as const,
    // Touch and click-focus arrive too late: prefetch would race the actual navigation.
    onPointerEnter: (event: Pick<PointerEvent, 'pointerType'>) => {
      if (event.pointerType === 'mouse') triggerPrefetch();
    },
    onFocus: (event: { currentTarget: { matches(selector: string): boolean } }) => {
      if (event.currentTarget.matches(':focus-visible')) triggerPrefetch();
    },
  };
}
