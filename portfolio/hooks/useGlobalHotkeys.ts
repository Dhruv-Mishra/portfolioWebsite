"use client";

import { useCallback, useEffect, useEffectEvent, useRef, useState, useTransition } from 'react';
import type { AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { CHORD_ROUTE_MAP, CHORD_WINDOW_MS } from '@/lib/keybindings';
import { FINE_POINTER_QUERY } from '@/hooks/useMediaQuery';

// ── Helpers ────────────────────────────────────────────────────────────

/**
 * Return true when the current focus target is a user-editable field —
 * we never hijack keys while the user is typing.
 */
function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  return false;
}

interface UseGlobalHotkeysArgs {
  /** Next.js router — used for chord navigation (`g` then letter) */
  router: AppRouterInstance;
  /** Opens the shortcuts overlay (typically bound to `?`) */
  openShortcuts: () => void;
  /** Toggles theme (typically bound to `t`) */
  toggleTheme: () => void;
  /** When false, the hook is a no-op (e.g. SSR / disabled state) */
  enabled?: boolean;
  /** Allow `?` on touch-primary devices once a hardware keyboard has been detected */
  allowShortcutsOnTouch?: boolean;
  /** Start with the `g` chord already armed (when a hybrid device's first key was `g`) */
  initialChordArmed?: boolean;
}

export interface UseGlobalHotkeysResult {
  /** True during the `g <letter>` chord window */
  chordActive: boolean;
  navigating: boolean;
}

/**
 * Global single-listener hotkey handler. Recognized bindings:
 *   `?`              — open shortcuts overlay (suppressed on touch-only devices unless a keyboard was detected)
 *   `t`              — toggle theme
 *   `g <letter>`     — chord-navigate to a route (expires after 1.2s)
 *
 * A single `window.keydown` listener is mounted — all branching happens in the
 * handler so that (a) we don't stack up listeners and (b) chord state is
 * synchronized with `chordActive` for the corner chit.
 *
 * The handler bails out if the user is typing in an input/textarea/contentEditable.
 */
export function useGlobalHotkeys({
  router,
  openShortcuts,
  toggleTheme,
  enabled = true,
  allowShortcutsOnTouch = false,
  initialChordArmed = false,
}: UseGlobalHotkeysArgs): UseGlobalHotkeysResult {
  const [chordActive, setChordActive] = useState(initialChordArmed);
  const chordArmedRef = useRef(initialChordArmed);
  const chordTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [navigating, startNavigation] = useTransition();
  const navigateTo = useEffectEvent((target: string) => startNavigation(() => router.push(target)));
  const showShortcuts = useEffectEvent(() => openShortcuts());
  const changeTheme = useEffectEvent(() => toggleTheme());

  const disarmChord = useCallback(() => {
    chordArmedRef.current = false;
    if (chordTimerRef.current) {
      clearTimeout(chordTimerRef.current);
      chordTimerRef.current = null;
    }
    setChordActive(false);
  }, []);

  const armChord = useCallback(() => {
    chordArmedRef.current = true;
    setChordActive(true);
    if (chordTimerRef.current) clearTimeout(chordTimerRef.current);
    chordTimerRef.current = setTimeout(disarmChord, CHORD_WINDOW_MS);
  }, [disarmChord]);

  useEffect(() => {
    if (!enabled) return;
    if (typeof window === 'undefined') return;

    // If mounted with an already-armed chord (hybrid device pressed `g` first), start its expiry timer.
    if (chordArmedRef.current && !chordTimerRef.current) {
      chordTimerRef.current = setTimeout(disarmChord, CHORD_WINDOW_MS);
    }

    // Probe pointer capability — `?` is a power-user shortcut and is suppressed
    // on touch-only devices unless a hardware keyboard was detected. Chord nav
    // is left enabled because external keyboards still send `g`, even on hybrid devices.
    const hoverMql = window.matchMedia(FINE_POINTER_QUERY);

    const handler = (e: KeyboardEvent) => {
      // Never hijack when the user is typing somewhere.
      if (isEditableTarget(e.target)) {
        disarmChord();
        return;
      }
      // Never hijack when the user is in the middle of a composing input.
      if (e.isComposing) return;
      // Ignore bindings with ctrl/meta/alt; those belong to system shortcuts.
      if (e.ctrlKey || e.metaKey || e.altKey) {
        disarmChord();
        return;
      }

      const key = e.key;

      // ── Chord continuation: `g` was pressed, now look for letter ──
      if (chordArmedRef.current) {
        const target = CHORD_ROUTE_MAP[key.toLowerCase()];
        disarmChord();
        if (target) {
          e.preventDefault();
          navigateTo(target);
          return;
        }
        // No matching route — fall through so keys like `?`, `t`, or another
        // `g` still reach their handlers instead of being swallowed by the
        // disarmed chord.
      }

      // ── `?` → show shortcuts (requires shift in most layouts) ──
      if (key === '?') {
        if (!hoverMql.matches && !allowShortcutsOnTouch) return;
        e.preventDefault();
        showShortcuts();
        return;
      }

      // ── `t` → toggle theme ──
      if (key === 't' || key === 'T') {
        e.preventDefault();
        changeTheme();
        return;
      }

      // ── `g` → arm chord ──
      if (key === 'g' || key === 'G') {
        armChord();
        return;
      }
    };

    window.addEventListener('keydown', handler);
    return () => {
      window.removeEventListener('keydown', handler);
      chordArmedRef.current = false;
      if (chordTimerRef.current) {
        clearTimeout(chordTimerRef.current);
        chordTimerRef.current = null;
      }
    };
  }, [enabled, allowShortcutsOnTouch, armChord, disarmChord]);

  return { chordActive: enabled && chordActive, navigating };
}
