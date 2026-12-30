"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import Link from '@/components/RouteLink';
import { usePathname, useRouter } from 'next/navigation';
import { Ellipsis, MessageSquare, Pencil, PenLine, Settings, SquareTerminal, Sticker, Volume2, VolumeX } from 'lucide-react';
import { ThemeToggle } from '@/components/ThemeToggle';
import GlobalVoiceFab from '@/components/voice/GlobalVoiceFab';
import { useReadingDown } from '@/hooks/useReadingDown';
import { setSoundsMutedImperative, useMasterVolume, useMatrixEscaped, useSoundsMuted, useStickerProgress } from '@/hooks/useStickers';
import { Z_INDEX } from '@/lib/designTokens';
import { requestDoodleModeToggle } from '@/lib/doodleModeEvents';
import { useAppHaptics } from '@/lib/haptics';
import { canWarmRoutes } from '@/lib/networkHints';
import { onSocialPress, SOCIALS } from '@/lib/socialLinks';
import { commitUserMasterVolume, soundManager } from '@/lib/soundManager';
import { cn } from '@/lib/utils';
import './site-dock.css';

const ITEM = 'dock-item press wiggle touch-manipulation focus-ring';
const ROW = 'more-row press wiggle touch-manipulation focus-ring';
const DOCK_STYLE = { zIndex: Z_INDEX.sidebar } as const;
const MORE_ROUTES = ['/guestbook', '/stickers', '/settings'] as const;

/**
 * The site's one set of tools, on every screen: Talk, Theme and More. A column in the right margin on desktop, a pill in
 * the corner on phones, where it steps aside while the visitor reads. Everything used less often is on the More card.
 */
export default function SiteDock({ onFeedbackClick }: { onFeedbackClick: () => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const moreId = useId();
  const moreRef = useRef<HTMLDivElement>(null);
  const warmedRef = useRef(false);
  const [open, setOpen] = useState(false);
  const reading = useReadingDown();
  const { externalLink, openPanel, toggle } = useAppHaptics();
  const muted = useSoundsMuted();
  const volume = Math.round(useMasterVolume() * 100);
  const { unlocked, total, hasUnseenSticker } = useStickerProgress();
  const escapedMatrix = useMatrixEscaped();

  const close = () => {
    if (moreRef.current?.matches(':popover-open')) moreRef.current.hidePopover();
  };
  useEffect(close, [pathname]);

  const row = (href: string, icon: ReactNode, label: ReactNode) => (
    <Link
      href={href}
      prefetch={false}
      onClick={() => {
        openPanel();
        close();
      }}
      aria-current={pathname === href ? 'page' : undefined}
      className={ROW}
    >
      {icon}
      {label}
    </Link>
  );

  return (
    <>
      <div
        data-site-dock
        data-reading-chrome
        data-tucked={(reading && !open) || undefined}
        data-on-chat={pathname.startsWith('/chat') || undefined}
        className="site-dock patch"
        style={DOCK_STYLE}
      >
        <GlobalVoiceFab className={ITEM} />
        <ThemeToggle className={ITEM} />
        <button
          type="button"
          popoverTarget={moreId}
          aria-expanded={open}
          aria-controls={moreId}
          onClick={toggle}
          className={ITEM}
        >
          <span className="dock-glyph">
            <Ellipsis size={24} strokeWidth={2.4} aria-hidden="true" />
            {hasUnseenSticker ? <span className="dock-dot" aria-hidden="true" /> : null}
          </span>
          More
        </button>
      </div>

      <div
        id={moreId}
        ref={moreRef}
        popover="auto"
        onToggle={(event) => {
          const isOpen = event.newState === 'open';
          setOpen(isOpen);
          if (!isOpen || warmedRef.current || !canWarmRoutes()) return;
          warmedRef.current = true;
          for (const route of MORE_ROUTES) {
            if (pathname !== route) router.prefetch(route);
          }
        }}
        aria-label="More"
        className="more-card sheet-material"
      >
        <div className="more-links" role="group" aria-label="Find me elsewhere">
          {SOCIALS.map((social) => (
            <a
              key={social.name}
              href={social.url}
              {...(social.url.startsWith('mailto:') ? {} : { target: '_blank', rel: 'noopener noreferrer' })}
              onClick={() => {
                externalLink();
                onSocialPress(social);
              }}
              className={cn('more-link press wiggle touch-manipulation focus-ring', social.color)}
            >
              <social.icon size={22} strokeWidth={2} aria-hidden="true" />
              {social.name}
            </a>
          ))}
        </div>

        <div className="more-rows" role="group" aria-label="Around the sketchbook">
          {row('/guestbook', <PenLine size={18} aria-hidden="true" />, 'Guestbook')}
          {row('/stickers', <Sticker size={18} aria-hidden="true" />, (
            <>
              Stickers
              <span className="more-count" data-new={hasUnseenSticker || undefined}>{unlocked}/{total}</span>
            </>
          ))}
          <button
            type="button"
            onClick={() => {
              openPanel();
              close();
              requestDoodleModeToggle();
            }}
            className={ROW}
          >
            <Pencil size={18} aria-hidden="true" />
            Doodle here
          </button>
          <button
            type="button"
            onClick={() => {
              openPanel();
              close();
              onFeedbackClick();
            }}
            data-feedback-trigger
            className={ROW}
          >
            <MessageSquare size={18} aria-hidden="true" />
            Feedback
          </button>
          {escapedMatrix ? row('/matrix-notes', <SquareTerminal size={18} aria-hidden="true" />, 'Matrix notes') : null}
        </div>

        <div className="more-rows" role="group" aria-label="Preferences">
          {row('/settings', <Settings size={18} aria-hidden="true" />, 'Settings')}
          <div className="more-sound">
            <button
              type="button"
              onClick={() => {
                const next = !muted;
                setSoundsMutedImperative(next);
                // Reaches the manager inside the gesture, so unmuting may start audio and answers with a tick.
                soundManager.setMuted(next);
                toggle();
                if (!next) soundManager.play('button-click');
              }}
              aria-pressed={muted}
              aria-label="Mute sounds"
              data-sound-toggle
              className="more-mute press touch-manipulation focus-ring"
            >
              {muted ? <VolumeX size={18} aria-hidden="true" /> : <Volume2 size={18} aria-hidden="true" />}
            </button>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={muted ? 0 : volume}
              aria-label="Volume"
              aria-valuetext={muted ? 'Muted' : `${volume} percent`}
              onChange={(event) => commitUserMasterVolume(Number(event.target.value) / 100)}
              className="master-volume-slider floating-volume-slider min-w-0 flex-1"
            />
          </div>
        </div>
      </div>
    </>
  );
}
