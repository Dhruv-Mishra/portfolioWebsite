"use client";

import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import { useTheme } from 'next-themes';
import { useGlobalHotkeys } from '@/hooks/useGlobalHotkeys';
import { useDiscoActive } from '@/hooks/useStickers';
import { Z_INDEX } from '@/lib/designTokens';
import { KEYBINDINGS } from '@/lib/keybindings';
import { runThemeToggle } from '@/lib/themeToggleAction';

/**
 * Lazy-loaded overlay UI. The overlay is only pulled the first time the
 * user requests it via `?` or a site action.
 */
const ShortcutsOverlay = dynamic(() => import('@/components/ShortcutsOverlay'), {
  ssr: false,
  loading: () => null,
});

const CHORD_HINTS = KEYBINDINGS
  .filter((binding) => binding.group === 'Navigate' && binding.keys[0] === 'g' && binding.keys[1])
  .map((binding) => ({
    key: binding.keys[1],
    label: binding.label.replace(/^Go to\s+/i, '').toLowerCase(),
  }));

interface ShortcutsOverlayProviderProps {
  /** Key that triggered lazy mount on a hybrid touch+keyboard device */
  initialKey?: string | null;
  /** True when mounted after detecting a hardware keyboard on a non-desktop device */
  allowTouchShortcuts?: boolean;
}

/**
 * ShortcutsOverlayProvider — owns:
 *   - The open / closed state for the shortcuts overlay
 *   - The `open-shortcuts` CustomEvent bridge for site actions
 *   - All global hotkeys (`?`, `t`, and the `g <letter>` chord) and the corner chord-hint chit
 *
 * Sits at the root (inside providers) — mounted by `EagerEnhancements`.
 */
export default function ShortcutsOverlayProvider({
  initialKey = null,
  allowTouchShortcuts = false,
}: ShortcutsOverlayProviderProps) {
  const [overlay, setOverlay] = useState(() => (
    initialKey === '?' ? { isOpen: true, hasOpened: true } : { isOpen: false, hasOpened: false }
  ));
  const { isOpen, hasOpened } = overlay;
  const router = useRouter();
  const { resolvedTheme, setTheme } = useTheme();
  const discoActive = useDiscoActive();
  const consumedInitialThemeRef = useRef(false);

  const handleOpen = useCallback(() => {
    setOverlay((current) => (
      current.isOpen && current.hasOpened
        ? current
        : { isOpen: true, hasOpened: true }
    ));
  }, []);
  const handleClose = useCallback(() => {
    setOverlay((current) => (
      current.isOpen ? { ...current, isOpen: false } : current
    ));
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.addEventListener('open-shortcuts', handleOpen);
    return () => window.removeEventListener('open-shortcuts', handleOpen);
  }, [handleOpen]);

  // Theme toggle action — consumed by the global hotkey hook for `t`.
  const toggleTheme = useCallback(() => {
    runThemeToggle({
      discoActive,
      isDark: resolvedTheme === 'dark',
      setTheme,
    });
  }, [discoActive, resolvedTheme, setTheme]);

  const { chordActive } = useGlobalHotkeys({
    router,
    openShortcuts: handleOpen,
    toggleTheme,
    allowShortcutsOnTouch: allowTouchShortcuts,
    initialChordArmed: initialKey === 'g' || initialKey === 'G',
  });

  // Replay an initial `t` theme toggle that triggered lazy mounting on a hybrid device.
  useEffect(() => {
    if (consumedInitialThemeRef.current) return;
    if (initialKey !== 't' && initialKey !== 'T') return;
    consumedInitialThemeRef.current = true;
    toggleTheme();
  }, [initialKey, toggleTheme]);

  return (
    <>
      {chordActive ? (
        <div
          role="status"
          aria-live="polite"
          style={{ zIndex: Z_INDEX.toast }}
          className="fixed bottom-4 left-4 pointer-events-none max-w-[calc(100vw-2rem)] -rotate-1 rounded-sm border border-[var(--c-ink)]/20 bg-note-paper px-3 py-1.5 font-hand text-sm text-[var(--c-ink)] shadow-sticker"
        >
          <span className="font-code font-bold">g →</span>{' '}
          {CHORD_HINTS.map((hint, index) => (
            <Fragment key={hint.key}>
              {index > 0 ? <span className="mx-1 opacity-45" aria-hidden="true">·</span> : null}
              <span className="font-code text-xs font-bold">{hint.key}</span>{' '}
              <span>{hint.label}</span>
            </Fragment>
          ))}
        </div>
      ) : null}
      {hasOpened ? <ShortcutsOverlay isOpen={isOpen} onClose={handleClose} /> : null}
    </>
  );
}
