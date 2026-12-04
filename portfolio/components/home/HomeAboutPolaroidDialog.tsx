"use client";

import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { FlyoutClose, FlyoutDialog } from '@/components/ui/Flyout';
import { useEffectiveReducedMotion } from '@/hooks/useEffectiveReducedMotion';
import { ABOUT_PHOTO } from '@/lib/assets';
import { moveFocus } from '@/lib/quietFocus';
import { soundManager } from '@/lib/soundManager';

interface HomeAboutPolaroidDialogProps {
  open: boolean;
  onClose: () => void;
}

const FADE_CLOSE_MS = 160;

/** Top-layer Polaroid lightbox for the homepage portrait, loaded on first click. */
export default function HomeAboutPolaroidDialog({
  open,
  onClose,
}: HomeAboutPolaroidDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const closingTimerRef = useRef<number | null>(null);
  const closingRef = useRef(false);
  const reducedMotion = useEffectiveReducedMotion();

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    if (closingTimerRef.current !== null) {
      window.clearTimeout(closingTimerRef.current);
      closingTimerRef.current = null;
    }
    closingRef.current = false;
    if (!dialog.open) {
      dialog.showModal();
      window.dispatchEvent(new Event('sketchbook:raiseCursor'));
      if (document.activeElement instanceof HTMLElement && dialog.contains(document.activeElement)) {
        moveFocus(document.activeElement);
      }
      dialog.dataset.state = 'open';
      soundManager.play('modal-open');
    }
  }, [open]);

  const dismiss = useCallback(() => {
    const dialog = dialogRef.current;
    if (!dialog || !dialog.open || closingRef.current) return;
    closingRef.current = true;
    dialog.dataset.state = 'closing';
    soundManager.play('modal-close');

    const finish = () => {
      closingTimerRef.current = null;
      if (dialog.open) dialog.close();
      closingRef.current = false;
      onClose();
    };

    if (reducedMotion) {
      finish();
      return;
    }
    closingTimerRef.current = window.setTimeout(finish, FADE_CLOSE_MS);
  }, [onClose, reducedMotion]);

  const handleNativeClose = useCallback(() => {
    if (closingTimerRef.current !== null) {
      window.clearTimeout(closingTimerRef.current);
      closingTimerRef.current = null;
    }
    if (closingRef.current) return;
    onClose();
  }, [onClose]);

  useEffect(() => () => {
    if (closingTimerRef.current !== null) window.clearTimeout(closingTimerRef.current);
    if (dialogRef.current?.open) dialogRef.current.close();
  }, []);

  return (
    <FlyoutDialog
      dialogRef={dialogRef}
      mode="fade"
      labelledBy="home-about-polaroid-caption"
      onDismiss={dismiss}
      onClose={handleNativeClose}
    >
      {open ? (
        <figure className="flyout-sheet relative w-full max-w-[26rem] -rotate-1 bg-[var(--c-polaroid)] p-3 pb-5 text-[var(--c-polaroid-ink)] shadow-polaroid sm:p-4 sm:pb-6">
          <FlyoutClose onClose={dismiss} label="Close photo" />
          <span className="print-gloss block overflow-hidden bg-[var(--c-ink-faint)]/20">
            <Image
              src={ABOUT_PHOTO.src}
              alt={ABOUT_PHOTO.alt}
              width={400}
              height={400}
              unoptimized
              placeholder="blur"
              blurDataURL={ABOUT_PHOTO.blurDataURL}
              className="aspect-square w-full object-cover sepia-[.12]"
            />
          </span>
          <figcaption className="mt-4 px-1 text-center">
            <p
              id="home-about-polaroid-caption"
              className="font-hand text-2xl font-bold text-[var(--c-polaroid-ink)]"
            >
              Hi, I&apos;m Dhruv — Noida, IN
            </p>
            <p className="mt-1 font-body text-sm leading-relaxed text-[var(--c-polaroid-ink)]/80">
              AI agents &amp; Azure backends at Microsoft; lifting, chess, and overclocking off the clock.
            </p>
            <Link
              href="/about"
              prefetch={false}
              onClick={() => dialogRef.current?.close()}
              className="mt-2 inline-flex min-h-11 items-center font-hand text-lg font-bold text-indigo-800 underline decoration-wavy decoration-indigo-400 underline-offset-4 transition-colors duration-[var(--dur-micro)] hover:text-indigo-950 hover:decoration-indigo-600 focus-ring"
            >
              More about me →
            </Link>
          </figcaption>
        </figure>
      ) : null}
    </FlyoutDialog>
  );
}
