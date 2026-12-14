"use client";

import { startTransition, useCallback, useEffect, useRef, useState, type Ref } from "react";

// Leave a short scroll head start without mounting the offscreen chat on a cold phone visit.
const DEFAULT_NEAR_VIEWPORT_MARGIN = "160px 0px";

/**
 * Defers heavy client islands until their placeholder nears the viewport,
 * a voice call starts, or the caller triggers `mountNow()` explicitly (e.g. click/focus).
 */
export function useNearViewport(
  margin = DEFAULT_NEAR_VIEWPORT_MARGIN,
): [Ref<HTMLDivElement>, boolean, () => void] {
  const ref = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);

  const mountNow = useCallback(() => setNear(true), []);

  useEffect(() => {
    const slot = ref.current;
    if (near || !slot) return;
    const show = () => startTransition(() => setNear(true));
    const scroller = slot.closest<HTMLElement>("[data-route-scroll-container]");
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) show();
      },
      { root: scroller, rootMargin: margin },
    );
    observer.observe(slot);

    // Voice tools give page hosts only a moment to appear, so a live call mounts them at once.
    const showDuringCall = () => {
      if (document.documentElement.dataset.voiceMode) setNear(true);
    };
    showDuringCall();
    window.addEventListener("voice-mode:change", showDuringCall);

    return () => {
      observer.disconnect();
      window.removeEventListener("voice-mode:change", showDuringCall);
    };
  }, [margin, near]);

  return [ref, near, mountNow];
}
