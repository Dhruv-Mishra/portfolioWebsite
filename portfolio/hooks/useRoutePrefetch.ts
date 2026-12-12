"use client";

import { useCallback, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { canWarmCoreRoutes, canWarmNoncriticalAssets } from '@/lib/networkHints';

const IDLE_FALLBACK_MS = 150;

export interface RoutePrefetchOptions {
  /** Warm lightweight core routes on 3g as well as 4g (still respects Save-Data and 2g). */
  warmOn3g?: boolean;
}

/**
 * Prefetch policy for always-visible links:
 * - The active route is never prefetched.
 * - Pointer-down, hover, or focus calls `router.prefetch(href)` synchronously once
 *   (avoiding the React state closure race where `<Link prefetch={false}>` aborts on first tap).
 * - Automatic background warming waits until after `window.load` and an idle slice so it
 *   never competes with initial render/hydration, and respects Save-Data / slow links.
 * Spread the result onto a next/link `Link`.
 */
export function useRoutePrefetch(href: string, active = false, options?: RoutePrefetchOptions) {
  const router = useRouter();
  const prefetchedHrefRef = useRef<string | null>(null);
  const warmOn3g = options?.warmOn3g === true;

  const triggerPrefetch = useCallback(() => {
    if (active || !href) return;
    if (prefetchedHrefRef.current === href) return;
    prefetchedHrefRef.current = href;
    router.prefetch(href);
  }, [active, href, router]);

  useEffect(() => {
    if (active || !href || prefetchedHrefRef.current === href) return;
    if (typeof window === 'undefined') return;
    const allowed = warmOn3g ? canWarmCoreRoutes() : canWarmNoncriticalAssets();
    if (!allowed) return;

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
  }, [active, href, triggerPrefetch, warmOn3g]);

  return {
    prefetch: false as const,
    onPointerDown: triggerPrefetch,
    onMouseEnter: triggerPrefetch,
    onFocus: triggerPrefetch,
  };
}
