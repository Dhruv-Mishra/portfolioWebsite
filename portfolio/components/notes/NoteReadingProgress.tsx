"use client";

import { useEffect, useRef } from 'react';
import { useEffectiveReducedMotion } from '@/hooks/useEffectiveReducedMotion';
import { Z_INDEX } from '@/lib/designTokens';

const TRACK_STYLE = { zIndex: Z_INDEX.nav } as const;

export function NoteReadingProgress() {
  const reducedMotion = useEffectiveReducedMotion();
  const barRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (reducedMotion) return;
    const bar = barRef.current;
    const scroller = bar?.closest<HTMLElement>('[data-route-scroll-container]')
      ?? document.querySelector<HTMLElement>('[data-route-scroll-container]');
    if (!bar || !scroller) return;

    let rafId = 0;
    const sync = () => {
      rafId = 0;
      const max = scroller.scrollHeight - scroller.clientHeight;
      if (max <= 0) {
        bar.style.transform = 'scaleX(0)';
        bar.style.opacity = '0';
        return;
      }
      const ratio = Math.min(1, Math.max(0, scroller.scrollTop / max));
      bar.style.transform = `scaleX(${ratio})`;
      bar.style.opacity = ratio > 0.005 ? '1' : '0';
    };
    const schedule = () => {
      if (!rafId) rafId = window.requestAnimationFrame(sync);
    };

    sync();
    scroller.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });
    return () => {
      scroller.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [reducedMotion]);

  if (reducedMotion) return null;

  return (
    <div className="note-reading-progress" style={TRACK_STYLE} aria-hidden="true">
      <span ref={barRef} className="note-reading-progress__bar" />
    </div>
  );
}
