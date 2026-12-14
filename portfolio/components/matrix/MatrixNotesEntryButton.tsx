'use client';

/**
 * MatrixNotesEntryButton — site-wide affordance that takes unlocked users
 * directly to `/matrix-notes` without re-escaping.
 *
 * Visibility:
 *   - Hidden for locked users (never rendered — zero bundle cost on their
 *     first paint since the parent gates on `useMatrixEscaped()`).
 *   - Hidden while the matrix overlay is active (the overlay has its own
 *     escape affordance).
 *   - Hidden on `/matrix-notes` itself (no self-link).
 *
 * Position:
 *   Fixed to the bottom-right area (desktop) / bottom-left area (mobile),
 *   tucked near the existing social sidebar so it doesn't fight the
 *   guestbook/sticker glance badge. Tap target 44×44, emerald outlined
 *   pill, subtle pulse to draw the eye without being noisy.
 */

import Link from '@/components/RouteLink';
import { usePathname } from 'next/navigation';
import { useMatrixActive, useMatrixEscaped } from '@/hooks/useStickers';
import { useIsMobile } from '@/hooks/useMediaQuery';
import { FONT_STACKS, Z_INDEX } from '@/lib/designTokens';

export default function MatrixNotesEntryButton(): React.ReactElement | null {
  const pathname = usePathname();
  const escaped = useMatrixEscaped();
  const matrixActive = useMatrixActive();
  const isMobile = useIsMobile();

  if (!escaped) return null;
  if (matrixActive) return null;
  if (pathname === '/matrix-notes') return null;
  // On mobile /chat, the floating pill competes with the chat input chrome
  // and adds clutter. Hide it there only — desktop and other routes keep it.
  if (isMobile && pathname === '/chat') return null;

  return (
    <Link
      href="/matrix-notes"
      aria-label="Open matrix notes — the secret post-escape wall"
      title="Matrix notes"
      className="fixed bottom-[var(--c-dock-clear)] left-[calc(var(--c-binding-w)+max(1rem,env(safe-area-inset-left,0px)))] md:bottom-[calc(env(safe-area-inset-bottom,0px)+1rem)] md:left-auto md:right-6 inline-flex items-center gap-2 min-h-[44px] min-w-[44px] px-3 md:px-4 rounded-full border border-emerald-400/60 bg-black/60 backdrop-blur-[2px] font-code text-[11px] md:text-xs tracking-[0.2em] uppercase text-emerald-200 shadow-[0_0_18px_rgba(16,185,129,0.35)] transition-[box-shadow,transform,background-color] duration-200 hover:bg-black/75 hover:shadow-[0_0_26px_rgba(16,185,129,0.55)] hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300 pointer-events-auto"
      style={{ zIndex: Z_INDEX.nav }}
      prefetch={false}
      data-clickable
    >
      <MatrixGlyph size={16} />
      <span className="hidden md:inline">matrix notes</span>
      <span className="md:hidden">notes</span>
    </Link>
  );
}

function MatrixGlyph({ size }: { size: number }): React.ReactElement {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="2" y="2" width="12" height="12" rx="2" opacity="0.85" />
      <text
        x="8"
        y="11"
        textAnchor="middle"
        fontFamily={FONT_STACKS.mono}
        fontSize="7"
        fontWeight="bold"
        stroke="none"
        fill="currentColor"
      >
        &gt;_
      </text>
    </svg>
  );
}
