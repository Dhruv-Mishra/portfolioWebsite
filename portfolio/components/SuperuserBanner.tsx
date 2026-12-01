'use client';

/**
 * SuperuserBanner — the premium gold-foil celebration card that sits above
 * the sticker grid on `/stickers` once the superuser sticker has been earned.
 *
 * Passive display mode (post-refactor):
 *   - This component is ALWAYS rendered in persistent / quiet mode. It shows
 *     the foil card, the medal, the shimmer streak — but it no longer plays
 *     the reveal fanfare, fires confetti, or writes `superuserRevealedAt`.
 *   - Those side effects moved to `SuperuserToast` (a sitewide portal that
 *     mounts wherever the user earns superuser, including `/projects`,
 *     `/about`, etc.). The toast owns the reveal moment exactly once.
 *   - When the user navigates to `/stickers` AFTER dismissing the toast,
 *     the banner fades in quietly — no scale-spring, no confetti.
 *
 * The banner is **only** rendered on `/stickers`. No sitewide presence.
 */

import { memo } from 'react';
import SuperuserCard from '@/components/superuser/SuperuserCard';

interface SuperuserBannerProps {
  /** Timestamp the superuser sticker was earned (from store `unlockedAt.superuser`). */
  earnedAt: number | undefined;
}

function SuperuserBannerImpl({ earnedAt }: SuperuserBannerProps): React.ReactElement {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      aria-label="Superuser sticker unlocked. Every sticker collected."
      className="superuser-banner animate-banner-in relative mx-auto mb-6 md:mb-10 max-w-xl w-full"
      data-fresh-reveal="false"
    >
      <SuperuserCard earnedAt={earnedAt} showConfetti={false} showGlow={false} />
    </div>
  );
}

export default memo(SuperuserBannerImpl);
