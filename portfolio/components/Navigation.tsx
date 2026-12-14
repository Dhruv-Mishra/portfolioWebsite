"use client";
import type { CSSProperties } from 'react';
import { usePathname } from 'next/navigation';
import Link from '@/components/RouteLink';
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
const NAV_STYLE = {
    zIndex: Z_INDEX.nav,
    viewTransitionName: 'sketchbook-nav',
    '--tab-active': `${NAV_POSITIONS.active}px`,
    '--tab-hover': `${NAV_POSITIONS.hovered}px`,
} as CSSProperties;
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

export default function Navigation() {
    const pathname = usePathname();
    const { navigate } = useAppHaptics();
    const activeIndex = LINKS.findIndex((link) => isRouteMatch(pathname, link.href));

    return (
        <nav
            className="fixed top-0 left-0 w-full md:w-auto md:left-auto md:right-12 flex flex-nowrap justify-center md:justify-end gap-1 sm:gap-2 md:gap-4 perspective-[500px]"
            aria-label="Main navigation"
            style={NAV_STYLE}
        >
            {LINKS.map((item, i) => (
                <NavTab
                    key={item.href}
                    item={item}
                    index={i}
                    active={activeIndex === i}
                    transitionTypes={getTransitionDirection(pathname, activeIndex, i, item.href)}
                    onPress={navigate}
                />
            ))}
        </nav>
    );
}

function NavTab({
    item,
    index,
    active,
    transitionTypes,
    onPress,
}: {
    item: NavItem;
    index: number;
    active: boolean;
    transitionTypes?: string[];
    onPress: () => void;
}) {
    const colorKey = COLOR_ORDER[index];
    const color = NAV_TAB_COLORS[colorKey];
    const prefetchProps = useRoutePrefetch(item.href, active);
    const tabStyle = {
        clipPath: 'polygon(0% 0%, 100% 0%, 90% 100%, 10% 100%)',
        backgroundColor: color.bg,
        '--tab-y': `${active ? NAV_POSITIONS.active : NAV_POSITIONS.default}px`,
    } as CSSProperties;

    return (
        <Link
            href={item.href}
            transitionTypes={transitionTypes}
            onClick={onPress}
            {...prefetchProps}
            className="nav-tab-link touch-manipulation rounded-b-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
            aria-current={active ? 'page' : undefined}
        >
            <div
                data-color={colorKey}
                className={cn(
                    `nav-tab paper-texture animate-nav-tab animate-nav-tab-${index + 1}`,
                    "cursor-pointer transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95",
                    "pt-[var(--c-nav-tab-pt)] md:pt-[var(--c-nav-tab-pt-md)] pb-[var(--c-nav-tab-py)] md:pb-[var(--c-nav-tab-py-md)] px-[var(--c-nav-tab-px)] md:px-[var(--c-nav-tab-px-md)] rounded-b-lg shadow-md border-x-2 border-b-2 font-hand ink-heavy text-[length:var(--t-nav)] leading-[1.25rem] md:text-[length:var(--t-nav-md)] md:leading-[1.75rem] tracking-wide relative",
                    color.text, color.border,
                    active ? "z-20 scale-110 shadow-lg" : "z-10 opacity-90 hover:opacity-100"
                )}
                style={tabStyle}
            >
                {item.name}
            </div>
        </Link>
    );
}
