"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { pageTurn, type PageTurn } from '@/lib/pageTurn';
import { cn } from '@/lib/utils';

const ROUTE_SCROLL_CLASSES =
  'min-h-0 min-w-0 max-w-full overflow-y-auto overflow-x-clip px-3 sm:px-5 md:pl-12 md:pr-[var(--c-rail-gutter)] pt-[var(--c-page-header-h)] pb-[var(--c-page-footer-h)] ruler-scrollbar';

/** Room to finish a page: a pencil flourish, then air above the dock. */
const PAGE_END = (
  <div className="page-end" aria-hidden="true">
    <svg viewBox="0 0 160 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M4 14c14-8 22 8 36 0s22-8 36 0 22 8 36 0 22-8 30-2" />
      <path d="M150 8l6 4-6 5" />
    </svg>
  </div>
);

/** Where each page was left. The browser restores only the document's scroll, and every page here scrolls its own box. */
const scrollByPath = new Map<string, number>();

/** Back and Forward reopen a page where it was left; a followed link starts at the top. */
function useScrollRestoration(pathname: string) {
  const shown = useRef(pathname);
  const returningTo = useRef<string | null>(null);

  // Added once: Next's router is a parent, so its listener comes later, and it swaps the page before it returns.
  // Listeners on window run in the order they were added, whatever their capture flag.
  useEffect(() => {
    const onPopState = () => {
      returningTo.current = window.location.pathname === shown.current ? null : window.location.pathname;
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  return useCallback((node: HTMLDivElement) => {
    if (returningTo.current === pathname) node.scrollTop = scrollByPath.get(pathname) ?? 0;
    returningTo.current = null;
    shown.current = pathname;
    return () => { scrollByPath.set(pathname, node.scrollTop); };
  }, [pathname]);
}

export default function RouteScrollSurface({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const scrollRef = useScrollRestoration(pathname);
  const [trip, setTrip] = useState<{ path: string; turn?: PageTurn }>({ path: pathname });
  if (trip.path !== pathname) setTrip({ path: pathname, turn: pageTurn(trip.path, pathname) });
  const isChatRoute = pathname.startsWith('/chat');

  return (
    // Keyed by route so each page mounts a fresh scroll container.
    <div
      key={pathname}
      ref={scrollRef}
      className={cn(
        'relative z-10 h-full min-h-0',
        isChatRoute
          // Until the desk is narrower than the page by both gutters, it has to leave the dock its own.
          // From 79rem the title sits beside the tab rail; chat.css left-aligns it until there is room to centre it.
          ? 'min-h-0 min-w-0 max-w-full overflow-hidden p-0 md:max-[62rem]:pr-[var(--c-rail-gutter)] pt-[var(--c-page-header-h)] min-[79rem]:pt-[max(1rem,env(safe-area-inset-top))]'
          : ROUTE_SCROLL_CLASSES,
      )}
      data-route-scroll-container
      data-turn={trip.turn}
    >
      <div className="relative z-10 h-full min-h-full min-w-0" data-route-scroll-content>
        {children}
        {isChatRoute ? null : PAGE_END}
      </div>
    </div>
  );
}
