"use client";

import { useCallback, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import { ABOUT_PHOTO } from '@/lib/assets';
import { moveFocus } from '@/lib/quietFocus';

const HomeAboutPolaroidDialog = dynamic(
  () => import('@/components/home/HomeAboutPolaroidDialog'),
  { ssr: false, loading: () => null },
);

/** Homepage About portrait button; lazy-loads the Polaroid lightbox only on first click. */
export default function HomeAboutPolaroid() {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [dialogState, setDialogState] = useState({ requested: false, open: false });

  const handleClose = useCallback(() => {
    setDialogState((current) => ({ ...current, open: false }));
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
        onClick={() => setDialogState({ requested: true, open: true })}
        className="-rotate-3 shrink-0 cursor-pointer bg-[var(--c-polaroid)] p-1.5 pb-5 shadow-polaroid focus-ring"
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
            className="size-28 object-cover sepia-[.2] md:size-32"
          />
        </span>
      </button>

      {dialogState.requested ? (
        <HomeAboutPolaroidDialog
          open={dialogState.open}
          onClose={handleClose}
        />
      ) : null}
    </>
  );
}
