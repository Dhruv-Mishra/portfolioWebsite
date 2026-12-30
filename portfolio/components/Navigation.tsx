"use client";
import type { CSSProperties } from 'react';
import { usePathname } from 'next/navigation';
import Link from '@/components/RouteLink';
import { useRoutePrefetch } from '@/hooks/useRoutePrefetch';
import { useAppHaptics } from '@/lib/haptics';
import { isRouteMatch } from '@/lib/pageTurn';
import { cn } from '@/lib/utils';
import { NAV_TAB_COLORS, NAV_POSITIONS, Z_INDEX } from '@/lib/designTokens';

interface NavItem {
    name: string;
    href: string;
}

const LINKS: NavItem[] = [
    { name: 'Home', href: '/' },
    { name: 'Projects', href: '/projects' },
    { name: 'Notes', href: '/notes' },
    { name: 'About', href: '/about' },
    { name: 'Chat', href: '/chat' },
];

const COLOR_ORDER = ['pink', 'yellow', 'blue', 'green', 'coral'] as const;
const NAV_STYLE = {
    zIndex: Z_INDEX.nav,
    '--tab-rest': `${NAV_POSITIONS.default}px`,
    '--tab-active': `${NAV_POSITIONS.active}px`,
    '--tab-hover': `${NAV_POSITIONS.hovered}px`,
} as CSSProperties;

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
    onPress,
}: {
    item: NavItem;
    index: number;
    active: boolean;
    onPress: () => void;
}) {
    const colorKey = COLOR_ORDER[index];
    const color = NAV_TAB_COLORS[colorKey];
    const prefetchProps = useRoutePrefetch(item.href, active);
    const tabStyle = {
        clipPath: 'polygon(0% 0%, 100% 0%, 90% 100%, 10% 100%)',
        '--tab-paper': color.bg,
        '--i': index,
        '--tab-y': `${active ? NAV_POSITIONS.active : NAV_POSITIONS.default}px`,
    } as CSSProperties;

    return (
        <Link
            href={item.href}
            onClick={onPress}
            {...prefetchProps}
            className="nav-tab-link touch-manipulation rounded-b-lg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
            aria-current={active ? 'page' : undefined}
        >
            <div
                data-color={colorKey}
                className={cn(
                    'nav-tab animate-nav-tab',
                    "cursor-pointer transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-95",
                    "pt-[var(--c-nav-tab-pt)] md:pt-[var(--c-nav-tab-pt-md)] pb-[var(--c-nav-tab-py)] md:pb-[var(--c-nav-tab-py-md)] px-[var(--c-nav-tab-px)] md:px-[var(--c-nav-tab-px-md)] font-hand ink-heavy text-[length:var(--t-nav)] leading-[1.25rem] md:text-[length:var(--t-nav-md)] md:leading-[1.75rem] tracking-wide relative",
                    color.text,
                    active ? "z-20 scale-110" : "z-10"
                )}
                style={tabStyle}
            >
                {item.name}
            </div>
        </Link>
    );
}
