"use client";

/**
 * StickerGlanceBadge: tilted index card near the top-left binding that shows
 * `{unlocked}/{total}` pinned and links to /stickers once the visitor has
 * earned at least one sticker. Gently fades and slides in and auto-tucks.
 */
import { memo, useEffect, useState } from 'react';
import Link from '@/components/RouteLink';
import { usePathname } from 'next/navigation';
import { useStickerProgress } from '@/hooks/useStickers';
import { useRoutePrefetch } from '@/hooks/useRoutePrefetch';
import { useAppHaptics } from '@/lib/haptics';
import { STICKER_FAMILIES, Z_INDEX } from '@/lib/designTokens';
import { Tooltip } from '@/components/ui/Tooltip';
import { cn } from '@/lib/utils';

const StickerStackGlyph = memo(function StickerStackGlyph({ size = 18 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <circle cx="9" cy="10" r="6.5" fill={STICKER_FAMILIES.denim.bg} stroke={STICKER_FAMILIES.denim.ink} strokeWidth="1.5" />
      <circle cx="15" cy="13" r="6.5" fill={STICKER_FAMILIES.sunshine.bg} stroke={STICKER_FAMILIES.sunshine.ink} strokeWidth="1.5" />
      <circle cx="12" cy="17" r="5.5" fill={STICKER_FAMILIES.rose.bg} stroke={STICKER_FAMILIES.rose.ink} strokeWidth="1.5" />
    </svg>
  );
});

export default function StickerGlanceBadge(): React.ReactElement | null {
  const pathname = usePathname();
  const prefetchProps = useRoutePrefetch('/stickers', pathname === '/stickers');
  const { unlocked, total, hasUnseenSticker } = useStickerProgress();
  const { navigate } = useAppHaptics();
  const [entered, setEntered] = useState(false);
  const [tuckedFor, setTuckedFor] = useState<{ pathname: string; unlocked: number } | null>(null);

  const shouldRender = unlocked > 0 && pathname !== '/stickers';
  const isTucked = tuckedFor?.pathname === pathname && tuckedFor?.unlocked === unlocked;
  const isShown = shouldRender && entered && !isTucked;

  useEffect(() => {
    if (!shouldRender) return;
    const rafId = window.requestAnimationFrame(() => setEntered(true));
    const timeoutId = window.setTimeout(() => setTuckedFor({ pathname, unlocked }), 6000);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timeoutId);
    };
  }, [shouldRender, pathname, unlocked]);

  // Reward actual discovery only; hide on the album page itself.
  if (!shouldRender) return null;

  return (
    <Tooltip label={`Sticker album, ${unlocked}/${total} pinned`} side="bottom">
      <Link
        href="/stickers"
        {...prefetchProps}
        onClick={navigate}
        data-sticker-glance
        aria-label={`${unlocked}/${total} stickers pinned, open the sticker album`}
        aria-hidden={isShown ? undefined : true}
        tabIndex={isShown ? undefined : -1}
        className={cn(
          'fixed top-4 left-[calc(var(--c-binding-w-md)+1rem)] hidden md:flex -rotate-2 bg-[var(--c-paper)] border-2 border-dashed border-[var(--c-grid)]/50 rounded shadow-md min-h-11 pl-2.5 pr-3 py-1.5 items-center gap-1.5 font-hand text-base text-[var(--c-ink)] transition-[opacity,transform] duration-300 ease-[var(--ease-paper)] hover:scale-105 hover:-rotate-1 active:scale-95 focus-ring',
          isShown ? 'opacity-100 translate-y-0 pointer-events-auto' : 'opacity-0 -translate-y-2 pointer-events-none',
        )}
        style={{ zIndex: Z_INDEX.sidebar }}
        data-disco-bounce="3"
      >
        <StickerStackGlyph size={18} />
        <span aria-hidden="true">
          {unlocked}/{total}
        </span>
        {hasUnseenSticker && (
          <span
            className="absolute -top-1 -right-1 w-3 h-3 rounded-full shadow border-2 border-emerald-500 bg-emerald-300 animate-pulse"
            aria-hidden="true"
          />
        )}
      </Link>
    </Tooltip>
  );
}
