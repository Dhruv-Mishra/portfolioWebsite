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

/** By now the first page's entrances have played. */
const SETTLED_MS = 2500;

export default function SoundRouteListener(): null {
  const pathname = usePathname();
  const previousPathRef = useRef<string | null>(null);

  // From here on a page turn is the only entrance a page needs, so cards and pins stop playing theirs.
  useEffect(() => {
    const timer = window.setTimeout(() => { document.documentElement.dataset.settled = ''; }, SETTLED_MS);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const previous = previousPathRef.current;
    if (previous === null) {
      previousPathRef.current = pathname;
      return;
    }
    if (previous === pathname) return;
    previousPathRef.current = pathname;
    // The home title drops in once per visit to the site; after that it only hops (components/home/hero-title.css).
    if (previous === '/') document.documentElement.dataset.metHero = '';
    soundManager.play('page-flip');
  }, [pathname]);

  return null;
}
