"use client";

import { useEffectEvent, useLayoutEffect, type RefObject } from 'react';
import { moveFocus } from '@/lib/quietFocus';

const FOCUSABLE_SELECTOR = 'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

/** Android's Back gesture; not in TypeScript's DOM types yet. */
type CloseWatcherConstructor = new () => { onclose: (() => void) | null; destroy(): void };

export interface UseDialogFocusOptions {
  /** Ref to the dialog element that traps focus */
  containerRef: RefObject<HTMLElement | null>;
  /** Whether the dialog is currently open */
  isOpen: boolean;
  /** Called when the user presses Escape or goes Back on Android */
  onClose: () => void;
  /** Which element receives focus on open: first focusable control (default) or the dialog container itself */
  initialFocus?: 'first' | 'container';
}

/**
 * Shared accessibility lifecycle for portaled dialogs:
 * - Saves `document.activeElement` before open and restores focus on close
 * - Locks `document.body.style.overflow` while open, restoring the prior value
 * - Focuses the first focusable control or the container on open
 * - Traps `Tab` / `Shift+Tab` within focusable elements inside the container
 * - Calls `onClose` on `Escape` and on Android's Back gesture, which would otherwise leave the page
 */
export function useDialogFocus({
  containerRef,
  isOpen,
  onClose,
  initialFocus = 'first',
}: UseDialogFocusOptions): void {
  const requestClose = useEffectEvent(() => onClose());

  useLayoutEffect(() => {
    if (!isOpen) return;
    const container = containerRef.current;
    if (!container) return;

    const originalOverflow = document.body.style.overflow;
    const scroller = typeof document.querySelector === 'function'
      ? document.querySelector<HTMLElement>('[data-route-scroll-container]')
      : null;
    const originalScrollerOverflow = scroller?.style.overflow ?? '';
    const opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
      ? document.activeElement
      : null;

    const getFocusable = (): HTMLElement[] => Array.from(
      container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
    ).filter((element) => {
      if (element.hasAttribute('disabled') || element.getAttribute('aria-hidden') === 'true') return false;
      if (typeof element.closest === 'function' && element.closest('[inert]')) return false;
      if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
        const style = window.getComputedStyle(element);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
      }
      return true;
    });

    document.body.style.overflow = 'hidden';
    if (scroller) scroller.style.overflow = 'hidden';
    moveFocus(initialFocus === 'container' ? container : (getFocusable()[0] ?? container));

    const { CloseWatcher } = globalThis as unknown as { CloseWatcher?: CloseWatcherConstructor };
    const backGesture = CloseWatcher ? new CloseWatcher() : null;
    if (backGesture) backGesture.onclose = () => requestClose();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (container.closest?.('[inert]') || (event.target instanceof HTMLElement && event.target.closest?.('[data-voice-stage]'))) return;
      if (event.key === 'Escape') {
        event.stopPropagation?.();
        // Keeps the same key press from closing the dialog a second time through CloseWatcher.
        event.preventDefault?.();
        requestClose();
        return;
      }
      if (event.key !== 'Tab') return;

      const focusable = getFocusable();
      if (focusable.length === 0) {
        event.preventDefault();
        container.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !container.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !container.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      backGesture?.destroy();
      document.body.style.overflow = originalOverflow;
      if (scroller) scroller.style.overflow = originalScrollerOverflow;
      moveFocus(opener);
    };
  }, [containerRef, isOpen, initialFocus]);
}
