"use client";

import { lazy, useCallback, useRef, useState } from 'react';
import Image from 'next/image';
import { DeferredDialog } from '@/components/ui/DeferredDialog';
import { ABOUT_PHOTO } from '@/lib/assets';
import { moveFocus } from '@/lib/quietFocus';
import { cn } from '@/lib/utils';

const HomeAboutPolaroidDialog = lazy(() => import('@/components/home/HomeAboutPolaroidDialog'));

/** Homepage About portrait button; lazy-loads the Polaroid lightbox only on first click. */
export default function HomeAboutPolaroid({ className }: { className?: string }) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  const handleClose = useCallback(() => {
    setOpen(false);
    moveFocus(triggerRef.current);
  }, []);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-hover-tilt
        aria-haspopup="dialog"
        aria-label="Look closer at Dhruv's photo"
        onClick={() => setOpen(true)}
        className={cn('-rotate-3 shrink-0 cursor-pointer self-start bg-[var(--c-polaroid)] p-1.5 pb-5 shadow-polaroid focus-ring', className)}
      >
        <span className="print-gloss block">
          <Image
            src={ABOUT_PHOTO.thumbSrc}
            alt={ABOUT_PHOTO.alt}
            width={128}
            height={128}
            unoptimized
            loading="lazy"
            placeholder="blur"
            blurDataURL={ABOUT_PHOTO.blurDataURL}
            className="size-28 object-cover sepia-[.2] md:size-36 lg:size-32 xl:size-44"
          />
        </span>
      </button>

      <DeferredDialog open={open} label="the photo" onCancel={handleClose}>
        <HomeAboutPolaroidDialog open={open} onClose={handleClose} />
      </DeferredDialog>
    </>
  );
}
