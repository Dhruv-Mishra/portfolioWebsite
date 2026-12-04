"use client";

import { useCallback, useEffect, useRef, useState, type Ref } from "react";

// The route scrolls inside its own container, so proximity is measured against it, with a short lead.
const DEFAULT_NEAR_VIEWPORT_MARGIN = "25% 0px";

/**
 * Defers heavy client islands until their placeholder nears the viewport, the user scrolls,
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
    const show = () => setNear(true);
    const scroller = slot.closest<HTMLElement>("[data-route-scroll-container]");
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) show();
      },
      { root: scroller, rootMargin: margin },
    );
    observer.observe(slot);

    // Scrolling at all is intent: start loading so the island is ready before it scrolls into view.
    const scrollTarget: HTMLElement | Window = scroller ?? window;
    scrollTarget.addEventListener("scroll", show, { once: true, passive: true });

    // Voice tools give page hosts only a moment to appear, so a live call mounts them at once.
    const showDuringCall = () => {
      if (document.documentElement.dataset.voiceMode) show();
    };
    showDuringCall();
    window.addEventListener("voice-mode:change", showDuringCall);

    return () => {
      observer.disconnect();
      scrollTarget.removeEventListener("scroll", show);
      window.removeEventListener("voice-mode:change", showDuringCall);
    };
  }, [margin, near]);

  return [ref, near, mountNow];
}
