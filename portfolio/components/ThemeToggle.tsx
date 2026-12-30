"use client";

import { useTheme } from 'next-themes';
import { useDiscoActive } from '@/hooks/useStickers';
import { useAppHaptics } from '@/lib/haptics';
import { prepareThemeSounds, runThemeToggle } from '@/lib/themeToggleAction';

const GLYPH = { width: 24, height: 24, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true } as const;

const DISCO_BALL = (
    <svg {...GLYPH} strokeWidth="1.8" className="text-fuchsia-500">
        <path d="M12 2v3" />
        <circle cx="12" cy="13" r="7" className="fill-fuchsia-200/40 dark:fill-fuchsia-900/40" />
        <path d="M5 13h14M12 6v14" opacity="0.55" />
        <path d="M7 9c1.5 2 8 2 10 0M7 17c1.5-2 8-2 10 0" opacity="0.45" />
        <path d="M9 7.2c0.9 3 5.1 3 6 0M9 18.8c0.9-3 5.1-3 6 0" opacity="0.35" />
        <path d="M2.5 7.5l1.5-1M21.5 16.5l-1.5-1" opacity="0.6" />
    </svg>
);

const MOON = (
    <svg {...GLYPH} strokeWidth="2">
        <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
        <path d="M19 3v2M21 5h-2" className="opacity-50" />
    </svg>
);

const SUN = (
    <svg {...GLYPH} strokeWidth="2" className="text-amber-600">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2m-7.07-17.07 1.41 1.41m11.32 11.32 1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </svg>
);

/** Switches light and dark, or leaves disco mode. Client-only: its parents are never server rendered. */
export function ThemeToggle({ className }: { className?: string }) {
    const { setTheme, resolvedTheme } = useTheme();
    const { toggle } = useAppHaptics();
    const discoActive = useDiscoActive();
    const isDark = resolvedTheme === 'dark';

    return (
        <button
            type="button"
            onClick={() => {
                toggle();
                runThemeToggle({ discoActive, isDark, setTheme });
            }}
            onPointerEnter={prepareThemeSounds}
            onFocus={prepareThemeSounds}
            className={className}
            aria-label={discoActive ? 'Exit disco mode' : `Theme: switch to ${isDark ? 'light' : 'dark'}`}
            data-disco-bounce="1"
        >
            <span key={discoActive ? 'disco' : resolvedTheme} className="dock-glyph animate-theme-icon">
                {discoActive ? DISCO_BALL : isDark ? MOON : SUN}
            </span>
            {discoActive ? 'Exit disco' : 'Theme'}
        </button>
    );
}
