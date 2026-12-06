"use client";

import { useEffect, useEffectEvent, useRef, useSyncExternalStore, type ReactNode, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Presence, usePresence } from '@/components/ui/Presence';
import { useDialogFocus } from '@/hooks/useDialogFocus';
import { cn } from '@/lib/utils';
import { ANIMATION_TOKENS, Z_INDEX } from '@/lib/designTokens';
import { soundManager } from '@/lib/soundManager';

// ─── Types ──────────────────────────────────────────────────────────────────────

interface ModalProps {
  /** Whether the modal is visible */
  isOpen: boolean;
  /** Called when the user requests closing (backdrop click, Escape key) */
  onClose: () => void;
  /** Content rendered inside the animated modal card */
  children: ReactNode;
  /** Extra classes applied to the modal card element */
  className?: string;
  /** Inline styles applied to the modal card element (e.g. clipPath) */
  style?: CSSProperties;
  /** Accessible label for the dialog */
  ariaLabel?: string;
  /** ID of the element that labels the dialog */
  ariaLabelledBy?: string;
  /** ID of the element that describes the dialog */
  ariaDescribedBy?: string;
  /** Tailwind classes for the backdrop overlay.
   *  Default: "bg-black/20 dark:bg-black/40" (light tint) */
  backdropClassName?: string;
  /** Override Presence unmount delay (ms) when children run a longer exit animation. */
  exitDurationMs?: number;
}

const subscribeToClient = () => () => undefined;
/** Safety ceiling above the 460ms card-flight return animation. */
const MODAL_EXIT_SAFETY_MS = 800;

interface ModalContentProps extends Omit<ModalProps, 'isOpen'> {
  modalRef: React.RefObject<HTMLDivElement | null>;
}

function ModalContent({
  onClose,
  children,
  className,
  style,
  ariaLabel,
  ariaLabelledBy,
  ariaDescribedBy,
  backdropClassName = "bg-black/20 dark:bg-black/40",
  exitDurationMs,
  modalRef,
}: ModalContentProps) {
  const [isPresent, safeToRemove] = usePresence();
  const removeFromPresence = useEffectEvent(() => safeToRemove());

  useEffect(() => {
    if (isPresent) return;
    const exitDelayMs = exitDurationMs ?? ANIMATION_TOKENS.duration.normal * 1000;
    const timer = setTimeout(removeFromPresence, exitDelayMs);
    return () => clearTimeout(timer);
  }, [exitDurationMs, isPresent]);

  useDialogFocus({
    containerRef: modalRef,
    isOpen: isPresent,
    onClose,
  });

  const presenceState = isPresent ? 'entered' : 'exiting';

  return (
    <>
      <div
        data-presence-state={presenceState}
        onClick={onClose}
        className={cn("fixed inset-0 presence-backdrop", backdropClassName)}
        style={{ zIndex: Z_INDEX.modal }}
        aria-hidden="true"
      />

      <div
        className="fixed inset-0 overflow-y-auto overflow-x-hidden overscroll-contain"
        onClick={onClose}
        style={{ zIndex: Z_INDEX.modal }}
      >
        <div
          className="flow-root min-h-full"
          style={{
            paddingLeft: 'env(safe-area-inset-left, 0px)',
            paddingRight: 'env(safe-area-inset-right, 0px)',
            paddingBottom: 'env(safe-area-inset-bottom, 0px)',
          }}
        >
          <div
            ref={modalRef}
            data-presence-state={presenceState}
            className={cn("relative mx-3 md:mx-auto will-change-transform presence-modal-card", className)}
            style={style}
            role="dialog"
            aria-modal="true"
            aria-label={ariaLabel}
            aria-labelledby={ariaLabelledBy}
            aria-describedby={ariaDescribedBy}
            tabIndex={-1}
            onClick={(event) => event.stopPropagation()}
          >
            {children}
          </div>
        </div>
      </div>
    </>
  );
}

// ─── Component ──────────────────────────────────────────────────────────────────

/**
 * Shared modal shell — renders via portal to `document.body` so it escapes
 * every parent stacking context. Provides:
 *
 * - Backdrop overlay with fade animation
 * - Scrollable viewport wrapper
 * - Animated card (fadeScaleRotate entrance / exit, gentle spring)
 * - Body scroll lock while open
 * - Escape-key dismissal
 * - Focus-trap skeleton (consumers can extend)
 * - `role="dialog"` + `aria-modal="true"`
 *
 * Consumers supply their own close button, tape decoration, and content.
 */
export function Modal({
  isOpen,
  onClose,
  children,
  className,
  style,
  ariaLabel,
  ariaLabelledBy,
  ariaDescribedBy,
  backdropClassName = "bg-black/20 dark:bg-black/40",
  exitDurationMs,
}: ModalProps) {
  const modalRef = useRef<HTMLDivElement>(null);
  const isClient = useSyncExternalStore(subscribeToClient, () => true, () => false);

  // ── Open / close sound cues ─────────────────────────────────────────
  // `isOpen` transitions are our cue. Skipping the very first mount means
  // a modal that boots already-open (rare but possible via state rehydration)
  // doesn't double-fire. The manager debounces within 200ms so a rapid open
  // → close → open doesn't machine-gun.
  const prevOpenRef = useRef<boolean | null>(null);
  useEffect(() => {
    if (prevOpenRef.current === null) {
      prevOpenRef.current = isOpen;
      if (isOpen) soundManager.play('modal-open');
      return;
    }
    if (prevOpenRef.current === isOpen) return;
    prevOpenRef.current = isOpen;
    soundManager.play(isOpen ? 'modal-open' : 'modal-close');
  }, [isOpen]);

  // ── Render ──────────────────────────────────────────────────────────
  if (!isClient) return null;

  return createPortal(
    <Presence exitDurationMs={MODAL_EXIT_SAFETY_MS}>
      {isOpen && (
        <ModalContent
          key="modal-content"
          modalRef={modalRef}
          onClose={onClose}
          className={className}
          style={style}
          ariaLabel={ariaLabel}
          ariaLabelledBy={ariaLabelledBy}
          ariaDescribedBy={ariaDescribedBy}
          backdropClassName={backdropClassName}
          exitDurationMs={exitDurationMs}
        >
          {children}
        </ModalContent>
      )}
    </Presence>,
    document.body,
  );
}
