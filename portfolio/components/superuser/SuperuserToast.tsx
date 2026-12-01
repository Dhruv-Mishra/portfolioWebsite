'use client';

/**
 * SuperuserToast — sitewide, centered reveal overlay that appears EXACTLY
 * ONCE when the user first earns the superuser sticker, no matter which
 * page they were on at the time.
 *
 * Mount contract:
 *   - Rendered through a portal into `document.body` at z-index above
 *     navigation but below the custom cursor layer.
 *   - Entrance: spring scale + fade (reduced-motion: fade only).
 *   - Exit: fade + gentle scale-down.
 *   - Backdrop: soft dim + backdrop-blur, clickable to dismiss.
 *   - Auto-dismiss after 7 seconds.
 *   - Dismiss on ESC / click-outside / explicit close button.
 *   - On dismiss → write `superuserRevealedAt = earnedAt` so it never
 *     appears again.
 *   - Confetti + glow pulse inside the card (shared SuperuserCard).
 *
 * Sound:
 *   - On mount: plays `superuser-fanfare` (short procedural flourish).
 *   - 300ms later: plays `disco-start` (MP3). The gap avoids the one-shot
 *     pre-emption collision — the fanfare is ~1.2s, so at t=0.3s we're
 *     still mid-sustain but the perceived "victory hit" is already through.
 *     Pre-emption fades the fanfare cleanly; from the listener's perspective
 *     the two merge into a single layered celebration.
 *
 * Accessibility:
 *   - role="alert" + aria-live="assertive" for immediate SR announcement.
 *   - Focusable close button.
 *   - ESC handler.
 *   - Respect reduced motion for entrance scale and persistent shimmer.
 */

import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { usePathname } from 'next/navigation';
import { X } from 'lucide-react';
import { Presence, usePresence } from '@/components/ui/Presence';
import SuperuserCard from '@/components/superuser/SuperuserCard';
import { useEffectiveReducedMotion } from '@/hooks/useEffectiveReducedMotion';
import { setSuperuserRevealedAtImperative } from '@/hooks/useStickers';
import { Z_INDEX } from '@/lib/designTokens';
import { soundManager } from '@/lib/soundManager';

interface SuperuserToastProps {
  /** Timestamp the superuser sticker was earned. Drives the confetti seed
   *  and the dismiss writeback. */
  earnedAt: number;
  /** Called when the toast has fully dismissed (after exit animation).
   *  Parent uses this to unmount the component from the tree. */
  onDismissed: () => void;
}

const AUTO_DISMISS_MS = 7000;
const FANFARE_TO_DISCO_DELAY_MS = 300;
const EXIT_ANIMATION_MS = 220;

interface SuperuserToastOverlayProps {
  earnedAt: number;
  reducedMotion: boolean;
  onBackdropClick: () => void;
  onCardClick: (e: React.MouseEvent) => void;
  onDismiss: () => void;
}

function SuperuserToastOverlay({
  earnedAt,
  reducedMotion,
  onBackdropClick,
  onCardClick,
  onDismiss,
}: SuperuserToastOverlayProps) {
  const [isPresent] = usePresence();
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);

  // Autofocus the close button for keyboard users on first mount.
  useEffect(() => {
    const el = closeButtonRef.current;
    if (!el) return;
    try {
      el.focus({ preventScroll: true });
    } catch {
      /* best-effort */
    }
  }, []);

  const presenceState = isPresent ? 'entered' : 'exiting';

  return (
    <div
      data-superuser-toast
      data-presence-state={presenceState}
      role="alert"
      aria-live="assertive"
      aria-atomic="true"
      onClick={onBackdropClick}
      className="fixed inset-0 flex items-center justify-center presence-backdrop"
      style={{
        zIndex: Z_INDEX.toast,
        background: 'var(--superuser-toast-backdrop, rgba(0,0,0,0.4))',
        backdropFilter: 'blur(6px)',
        WebkitBackdropFilter: 'blur(6px)',
      }}
    >
      <div
        data-presence-state={presenceState}
        onClick={onCardClick}
        className="relative pointer-events-auto px-4 w-full max-w-[520px] presence-superuser-card"
      >
        {/* Close button — absolute top-right inside the card frame */}
        <button
          ref={closeButtonRef}
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss superuser reveal"
          className="absolute top-2 right-2 z-30 w-8 h-8 rounded-full bg-black/20 hover:bg-black/40 text-white flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
        >
          <X size={16} aria-hidden="true" />
        </button>

        <SuperuserCard earnedAt={earnedAt} showConfetti={!reducedMotion} showGlow={!reducedMotion} />
      </div>
    </div>
  );
}

function SuperuserToastImpl({ earnedAt, onDismissed }: SuperuserToastProps): React.ReactElement | null {
  const reducedMotion = useEffectiveReducedMotion();
  const pathname = usePathname();
  const initialPathnameRef = useRef<string>(pathname);
  const [visible, setVisible] = useState<boolean>(true);
  const dismissedRef = useRef<boolean>(false);
  const notifiedDismissedRef = useRef<boolean>(false);
  const exitTimerRef = useRef<number | null>(null);

  // Guard so the two sound schedules + timestamp write fire exactly once
  // across the lifecycle, even under React 19 strict-mode double-mount.
  const firedSideEffectsRef = useRef<boolean>(false);

  const notifyDismissed = useCallback((): void => {
    if (notifiedDismissedRef.current) return;
    notifiedDismissedRef.current = true;
    if (exitTimerRef.current !== null) {
      window.clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
    onDismissed();
  }, [onDismissed]);

  /**
   * Dismiss the toast: write the revealed timestamp (so we never show again),
   * trigger exit animation, and call onDismissed at most once after exit.
   */
  const dismiss = useCallback((): void => {
    if (dismissedRef.current) return;
    dismissedRef.current = true;
    // Persist the reveal timestamp immediately so a page navigation during
    // the exit animation still records the dismissal.
    setSuperuserRevealedAtImperative(earnedAt);
    setVisible(false);
    // Fallback in case AnimatePresence onExitComplete does not fire.
    exitTimerRef.current = window.setTimeout(() => {
      notifyDismissed();
    }, EXIT_ANIMATION_MS);
  }, [earnedAt, notifyDismissed]);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, []);

  // Sound playback on mount. Schedule two sounds separated by ~300ms so the
  // fanfare is audible before disco-start fades it out via pre-emption.
  useEffect(() => {
    if (firedSideEffectsRef.current) return;
    firedSideEffectsRef.current = true;
    soundManager.play('superuser-fanfare');
    const soundTimer = window.setTimeout(() => {
      soundManager.play('disco-start');
    }, FANFARE_TO_DISCO_DELAY_MS);
    return () => window.clearTimeout(soundTimer);
  }, []);

  // Auto-dismiss timer.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      dismiss();
    }, AUTO_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [dismiss]);

  // ESC to dismiss.
  useEffect(() => {
    const handler = (evt: KeyboardEvent): void => {
      if (evt.key === 'Escape') dismiss();
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [dismiss]);

  // Dismiss on route change.
  useEffect(() => {
    if (pathname !== initialPathnameRef.current) {
      dismiss();
    }
  }, [pathname, dismiss]);

  // Backdrop click handler — any click on the backdrop (not inside the card)
  // dismisses. Prevent click bubbling inside the card from reaching the
  // backdrop via stopPropagation on the card's onClick.
  const handleBackdropClick = useCallback((): void => {
    dismiss();
  }, [dismiss]);

  const handleCardClick = useCallback((e: React.MouseEvent): void => {
    e.stopPropagation();
  }, []);

  // Portal target. On SSR return null; `dynamic(ssr:false)` at the caller
  // already guards this but belt-and-suspenders.
  if (typeof document === 'undefined') return null;

  const content = (
    <Presence exitDurationMs={EXIT_ANIMATION_MS} onExitComplete={notifyDismissed}>
      {visible && (
        <SuperuserToastOverlay
          key="superuser-toast-backdrop"
          earnedAt={earnedAt}
          reducedMotion={reducedMotion}
          onBackdropClick={handleBackdropClick}
          onCardClick={handleCardClick}
          onDismiss={dismiss}
        />
      )}
    </Presence>
  );

  return createPortal(content, document.body);
}

export default memo(SuperuserToastImpl);
