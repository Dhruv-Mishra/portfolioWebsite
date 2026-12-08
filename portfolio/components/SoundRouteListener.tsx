'use client';

/**
 * SoundRouteListener: plays the `page-flip` cue on every client-side route
 * change. Zero-DOM component mounted once at the layout level.
 *
 * Rules:
 *   - Skip the initial page load.
 *   - Skip hash-only changes (same pathname).
 */

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { soundManager } from '@/lib/soundManager';

export default function SoundRouteListener(): null {
  const pathname = usePathname();
  const previousPathRef = useRef<string | null>(null);

  useEffect(() => {
    const previous = previousPathRef.current;
    if (previous === null) {
      previousPathRef.current = pathname;
      return;
    }
    if (previous === pathname) return;
    previousPathRef.current = pathname;
    soundManager.play('page-flip');
  }, [pathname]);

  return null;
}
