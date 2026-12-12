"use client";
import React, { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import Link, { useLinkStatus } from 'next/link';
import { usePathname } from 'next/navigation';
import { useRoutePrefetch } from '@/hooks/useRoutePrefetch';
import { useAppHaptics } from '@/lib/haptics';
import { VALID_NAVIGATION_PATHS } from '@/lib/navigationPaths';
import { cn } from '@/lib/utils';
import { NAV_TAB_COLORS, NAV_POSITIONS, Z_INDEX } from '@/lib/designTokens';

interface NavItem {
    name: string;
    href: string;
}

const LINKS: NavItem[] = [
    { name: 'Home', href: '/' },
    { name: 'Projects', href: '/projects' },
    { name: 'About', href: '/about' },
    { name: 'Chat', href: '/chat' },
];

const COLOR_ORDER = ['pink', 'yellow', 'green', 'coral'] as const;
const PENDING_GRACE_MS = 150;
const OPTIMISTIC_NAV_TIMEOUT_MS = 10_000;

// Hoisted static styles to avoid allocation per render
const TAB_CLIP_STYLE = { clipPath: 'polygon(0% 0%, 100% 0%, 90% 100%, 10% 100%)' } as const;
const NAV_STYLE = { zIndex: Z_INDEX.nav, viewTransitionName: 'sketchbook-nav' } as const;
const FORWARD_TRANSITION: string[] = ['page-forward'];
const BACK_TRANSITION: string[] = ['page-back'];

function isRouteMatch(pathname: string, href: string): boolean {
    if (href === '/') return pathname === '/';
    return pathname === href || pathname.startsWith(`${href}/`);
}

function getCanonicalRouteIndex(pathname: string): number {
    for (let idx = VALID_NAVIGATION_PATHS.length - 1; idx >= 0; idx--) {
        if (isRouteMatch(pathname, VALID_NAVIGATION_PATHS[idx])) return idx;
    }
    return -1;
}

function getTransitionDirection(pathname: string, activeTabIndex: number, targetTabIndex: number, targetHref: string): string[] | undefined {
    if (activeTabIndex === targetTabIndex) return undefined;
    if (activeTabIndex !== -1) {
        return targetTabIndex > activeTabIndex ? FORWARD_TRANSITION : BACK_TRANSITION;
    }
    const currentCanonical = getCanonicalRouteIndex(pathname);
    const targetCanonical = VALID_NAVIGATION_PATHS.indexOf(targetHref as (typeof VALID_NAVIGATION_PATHS)[number]);
    if (currentCanonical !== -1 && targetCanonical !== -1) {
        return targetCanonical > currentCanonical ? FORWARD_TRANSITION : BACK_TRANSITION;
    }
    return targetTabIndex === 0 ? BACK_TRANSITION : FORWARD_TRANSITION;
}

/** Framework-owned pending marker. Must be a descendant of the Link whose navigation it reports. */
export function RoutePendingMarker() {
    const { pending } = useLinkStatus();
    return pending ? <RoutePendingFlag /> : null;
}

/**
 * Flags `<html data-route-pending>` when a Link navigation exceeds the grace window so fast
 * static transitions do not flash the top progress bar or disturb ViewTransition snapshots.
 */
function RoutePendingFlag() {
    useLayoutEffect(() => {
        let active = false;
        const root = document.documentElement;
        const timer = window.setTimeout(() => {
            active = true;
            root.dataset.routePending = String(Number(root.dataset.routePending ?? 0) + 1);
        }, PENDING_GRACE_MS);

        return () => {
            window.clearTimeout(timer);
            if (!active) return;
            const left = Number(root.dataset.routePending) - 1;
            if (left > 0) root.dataset.routePending = String(left);
            else delete root.dataset.routePending;
        };
    }, []);
    return null;
}

export default function Navigation() {
    const pathname = usePathname();
    const { navigate } = useAppHaptics();
    const [hoveredTab, setHoveredTab] = useState<string | null>(null);
    const [pendingNav, setPendingNav] = useState<{ href: string; from: string } | null>(null);
    const activeIndex = LINKS.findIndex((link) => isRouteMatch(pathname, link.href));

    const pendingHref =
        pendingNav && pendingNav.from === pathname && !isRouteMatch(pathname, pendingNav.href)
            ? pendingNav.href
            : null;
    const visualActiveIndex = pendingHref
        ? LINKS.findIndex((link) => isRouteMatch(pendingHref, link.href))
        : activeIndex;

    useEffect(() => {
        if (!pendingHref) return;
        const clear = () => setPendingNav(null);
        const timer = window.setTimeout(clear, OPTIMISTIC_NAV_TIMEOUT_MS);
        window.addEventListener('popstate', clear);
        return () => {
            window.clearTimeout(timer);
            window.removeEventListener('popstate', clear);
        };
    }, [pendingHref]);

    const onHoverStart = useCallback((name: string) => setHoveredTab(name), []);
    const onHoverEnd = useCallback(() => setHoveredTab(null), []);
    const onNavigateStart = useCallback((href: string) => {
        setPendingNav((prev) => (prev?.href === href && prev.from === pathname ? prev : { href, from: pathname }));
    }, [pathname]);

    return (
        <nav
            className="fixed top-0 left-0 w-full md:w-auto md:left-auto md:right-12 flex flex-nowrap justify-center md:justify-end gap-1 sm:gap-2 md:gap-4 perspective-[500px]"
            aria-label="Main navigation"
            style={NAV_STYLE}
        >
            {LINKS.map((item, i) => {
                const active = activeIndex === i;
                const visualActive = visualActiveIndex === i;
                const transitionTypes = getTransitionDirection(pathname, activeIndex, i, item.href);
                return (
                    <NavTab
                        key={item.name}
                        item={item}
                        index={i}
                        active={active}
                        visualActive={visualActive}
                        hovered={hoveredTab === item.name}
                        transitionTypes={transitionTypes}
                        onHoverStart={onHoverStart}
                        onHoverEnd={onHoverEnd}
                        onPress={navigate}
                        onNavigateStart={onNavigateStart}
                    />
                );
            })}
        </nav>
    );
}

/** Individual nav tab, memoized so only the hovered or active tab re-renders. */
const NavTab = React.memo(function NavTab({
    item,
    index,
    active,
    visualActive,
    hovered,
    transitionTypes,
    onHoverStart,
    onHoverEnd,
    onPress,
    onNavigateStart,
}: {
    item: NavItem;
    index: number;
    active: boolean;
    visualActive: boolean;
    hovered: boolean;
    transitionTypes?: string[];
    onHoverStart: (name: string) => void;
    onHoverEnd: () => void;
    onPress: () => void;
    onNavigateStart: (href: string) => void;
}) {
    const colorKey = COLOR_ORDER[index % COLOR_ORDER.length];
    const color = NAV_TAB_COLORS[colorKey];
    const y = visualActive ? NAV_POSITIONS.active : hovered ? NAV_POSITIONS.hovered : NAV_POSITIONS.default;
    const prefetchProps = useRoutePrefetch(item.href, active, { warmOn3g: item.href !== '/chat' });
    const tabStyle = {
        ...TAB_CLIP_STYLE,
        backgroundColor: color.bg,
        '--tab-y': `${y}px`,
        transform: 'translateY(var(--tab-y, -25px))',
    } as React.CSSProperties;

    return (
        <Link
            href={item.href}
            transitionTypes={transitionTypes}
            onClick={onPress}
            onNavigate={() => onNavigateStart(item.href)}
            {...prefetchProps}
            // Focus-visible ring lives on the anchor (the natural focus target)
            // rather than the inner clip-pathed div, so the ring is never cut
            // off by the tab's jagged bottom edge and keyboard users can reach
            // every nav tab with a clear indicator.
            className="touch-manipulation rounded-b-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
            {...(active ? { 'aria-current': 'page' as const } : {})}
        >
            <div
                onMouseEnter={() => onHoverStart(item.name)}
                onMouseLeave={onHoverEnd}
                data-color={colorKey}
                className={cn(
                    `nav-tab paper-texture animate-nav-tab animate-nav-tab-${index + 1}`,
                    "cursor-pointer transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95",
                    "pt-[var(--c-nav-tab-pt)] md:pt-[var(--c-nav-tab-pt-md)] pb-[var(--c-nav-tab-py)] md:pb-[var(--c-nav-tab-py-md)] px-[var(--c-nav-tab-px)] md:px-[var(--c-nav-tab-px-md)] rounded-b-lg shadow-md border-x-2 border-b-2 font-hand ink-heavy text-[length:var(--t-nav)] leading-[1.25rem] md:text-[length:var(--t-nav-md)] md:leading-[1.75rem] tracking-wide relative",
                    color.text, color.border,
                    visualActive ? "z-20 scale-110 shadow-lg" : "z-10 opacity-90 hover:opacity-100"
                )}
                style={tabStyle}
            >
                {item.name}
                <RoutePendingMarker />
            </div>
        </Link>
    );
});
