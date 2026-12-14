"use client";

import { useCallback, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { canWarmRoutes } from '@/lib/networkHints';

const IDLE_FALLBACK_MS = 150;

// Prefetching /chat would also load the offscreen home chat's entire dependency graph.
const IDLE_ROUTES = new Set(['/', '/projects', '/about']);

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
    if (active || !IDLE_ROUTES.has(href) || !canWarmRoutes()) return;

    let idleId: number | undefined;
    let timerId: number | undefined;

    const scheduleIdle = () => {
      if (typeof window.requestIdleCallback === 'function') {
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
