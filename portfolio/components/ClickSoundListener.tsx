'use client';

/**
 * ClickSoundListener: attaches one delegated click listener on document and
 * fires `button-click` when a click originates from an element marked
 * `data-clickable`.
 *
 * Also handles lightweight first-gesture audio priming (creates/resumes the
 * shared AudioContext on idle with zero network fetches).
 *
 * Skips:
 *   - keyboard pseudo-clicks (detail === 0)
 *   - clicks on the SoundToggleButton itself (it plays its own ack)
 *   - clicks inside the Terminal form row (terminal has its own keycap sound)
 *   - internal <a href> links that navigate to a different pathname, so
 *     navigation links play only `page-flip` and never double-fire
 *     `button-click` + `page-flip`
 */

import { useEffect } from 'react';
import { soundManager } from '@/lib/soundManager';
import { getMasterVolumeSync, getSoundsMutedSync } from '@/hooks/useStickers';

function normalizePathname(pathname: string): string {
  return pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
}

function isInternalPageNavigation(clickable: Element, evt: MouseEvent): boolean {
  if (evt.metaKey || evt.ctrlKey || evt.shiftKey || evt.altKey || evt.button !== 0) {
    return false;
  }
  const anchor = clickable.closest('a[href]') as HTMLAnchorElement | null;
  if (!anchor) return false;
  if (anchor.hasAttribute('download')) return false;
  const targetAttr = anchor.getAttribute('target');
  if (targetAttr && targetAttr !== '_self') return false;
  const rawHref = anchor.getAttribute('href');
  if (!rawHref || rawHref.startsWith('#')) return false;
  try {
    const url = new URL(rawHref, window.location.href);
    if (url.origin !== window.location.origin) return false;
    return normalizePathname(url.pathname) !== normalizePathname(window.location.pathname);
  } catch {
    return false;
  }
}

export default function ClickSoundListener(): null {
  useEffect(() => {
    if (typeof document === 'undefined') return;
    soundManager.setMuted(getSoundsMutedSync());
    soundManager.setMasterVolume(getMasterVolumeSync());

    function shouldFire(target: Element | null, evt: MouseEvent): boolean {
      if (!target) return false;
      const clickable = target.closest('[data-clickable]');
      if (!clickable) return false;
      if (clickable.closest('[data-sound-toggle]')) return false;
      if (isInternalPageNavigation(clickable, evt)) return false;
      if (clickable.closest('[aria-label="Terminal Command Input"], form > input, .font-code')) {
        const terminalForm = clickable.closest('form');
        if (terminalForm?.querySelector('[aria-label="Terminal Command Input"]')) {
          return false;
        }
      }
      return true;
    }

    // Ultra-lightweight first-gesture priming: creates/resumes the shared
    // AudioContext during an idle slice with zero MP3 fetches.
    let warmed = false;
    const prime = (): void => {
      if (warmed) return;
      warmed = true;
      const warm = () => soundManager.primeOnGesture();
      if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(warm, { timeout: 1500 });
      else window.setTimeout(warm, 300);
      document.removeEventListener('pointerdown', prime, { capture: true });
      document.removeEventListener('touchstart', prime, { capture: true });
      document.removeEventListener('keydown', prime, { capture: true });
    };
    const primeOpts: AddEventListenerOptions = { capture: true, passive: true };
    document.addEventListener('pointerdown', prime, primeOpts);
    document.addEventListener('touchstart', prime, primeOpts);
    document.addEventListener('keydown', prime, primeOpts);

    const handler = (evt: MouseEvent): void => {
      if (evt.detail === 0) return;
      const target = evt.target as Element | null;
      if (!shouldFire(target, evt)) return;
      soundManager.play('button-click');
    };

    document.addEventListener('click', handler, { capture: true, passive: true });
    return () => {
      document.removeEventListener('click', handler, { capture: true });
      document.removeEventListener('pointerdown', prime, { capture: true });
      document.removeEventListener('touchstart', prime, { capture: true });
      document.removeEventListener('keydown', prime, { capture: true });
    };
  }, []);

  return null;
}
