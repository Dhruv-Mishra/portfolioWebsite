"use client";
import { ArrowUpRight, Check, Link2, Pause, Play, Volume2, VolumeX, X } from 'lucide-react';
import { useCallback, useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { usePresence } from '@/components/ui/Presence';
import Image from 'next/image';
import Link from '@/components/RouteLink';
import MediaCarousel, { type MediaCarouselHandle, type MediaSlide } from '@/components/MediaCarousel';
import { AskAiButton } from '@/components/ui/AskAiButton';
import { MarkedText } from '@/components/ui/MarkedText';
import { Modal } from '@/components/ui/Modal';
import { useEffectiveReducedMotion } from '@/hooks/useEffectiveReducedMotion';
import { useSitePrefs } from '@/hooks/useSitePrefs';
import { unlockSticker, useMasterVolume, useSoundsMuted } from '@/hooks/useStickers';
import { TAPE_STYLE_DECOR } from '@/lib/constants';
import { Z_INDEX } from '@/lib/designTokens';
import { release, reset, secure, shownFastener } from '@/lib/fasteners';
import { boxOf, FLIGHT, fly, rotationOf, type Flight } from '@/lib/flight';
import { useAppHaptics } from '@/lib/haptics';
import { canAutoplayPreviewVideo } from '@/lib/networkHints';
import { soundManager } from '@/lib/soundManager';
import { SITE } from '@/lib/links';
import { getProjectThumbnail, getProjectVideoSources, type ProjectRecord } from '@/lib/projects';
import {
  CONTROL_PROJECT_VIDEO_EVENT,
  attachSiteActionResult,
  registerSiteActionHost,
  type ControlProjectVideoEventDetail,
} from '@/lib/siteActionEvents';
import type { SiteToolResult } from '@/lib/siteTools';
import '@/components/projects/projects.css';

interface ProjectModalProps {
  /** null hides the dialog. */
  project: ProjectRecord | null;
  onClose: () => void;
}

const VIDEO_UNAVAILABLE = 'project-video-unavailable';
const NEW_TAB = <span className="sr-only"> (opens in a new tab)</span>;
const EMPTY_SUBSCRIBE = () => () => {};

/** The wall card this sheet opened from, when it is on screen to fly from and back to. */
function visibleCard(slug: string): HTMLElement | null {
  const card = document.querySelector<HTMLElement>(`[data-project-card="${slug}"]`);
  if (!card) return null;
  const rect = card.getBoundingClientRect();
  return rect.bottom > 0 && rect.top < window.innerHeight ? card : null;
}

/** What fades in over the sheet's paper as the card's face fades out: the tape and everything on the page. */
const sheetContent = (sheet: HTMLElement) => [...sheet.querySelectorAll<HTMLElement>(':scope > [data-tape-strip], :scope > article > *')];

/**
 * Flies the sheet out of its wall card on open and back into it on close; without a card it keeps the default
 * entrance. The card's tape peels off as it leaves and rolls back on once it
 * lands. Only one flight runs at a time: closing mid-flight grounds the open flight before measuring, and a sheet
 * that comes back while it is still flying home (Back then Forward, voice) is grounded where it should be.
 */
function useCardFlight(slug: string) {
  const sheetRef = useRef<HTMLElement>(null);
  const reducedMotion = useEffectiveReducedMotion();
  const { noteFlight } = useSitePrefs();
  const [isPresent, safeToRemove] = usePresence();
  const flownRef = useRef<HTMLElement | null>(null);
  const flightRef = useRef<Flight | null>(null);
  const takeoffFinishedRef = useRef<Promise<void> | null>(null);
  const presentRef = useRef(isPresent);
  const enabled = !reducedMotion && noteFlight !== 'fade';

  const ground = useEffectEvent(() => {
    flightRef.current?.cleanup();
    flightRef.current = null;
  });

  const takeOff = useEffectEvent(() => {
    const sheet = sheetRef.current?.parentElement;
    // Voice can swap projects inside an open sheet; only the first project flies in.
    if (!sheet || sheet.dataset.opened !== undefined) return;
    sheet.dataset.opened = '';
    const candidate = enabled ? visibleCard(slug) : null;
    // Skip flying from a card whose entrance animation has not settled yet (e.g. direct route/voice open),
    // otherwise the cloned face captures opacity:0 and hides the freshly painted wall card behind it.
    const hostItem = candidate?.closest<HTMLElement>('li') ?? candidate;
    const card = candidate && Number.parseFloat(getComputedStyle(hostItem!).opacity || '1') >= 0.99
      ? candidate
      : null;
    if (!card) return;
    flownRef.current = card;
    const fastener = noteFlight === 'pin' ? shownFastener(card) : null;
    if (fastener) {
      soundManager.play('fastener-off');
      release(fastener);
    }
    const flight = fly({ sheet, face: card, from: boxOf(card, rotationOf(card)), content: sheetContent(sheet) });
    flightRef.current = flight;
    takeoffFinishedRef.current = flight.finished.then(() => undefined, () => undefined);
    card.dataset.away = '';
    void flight.finished.then(() => {
      if (flightRef.current === flight) ground();
    });
  });
  // Mount-only: the flight belongs to this sheet's first paint.
  useLayoutEffect(() => takeOff(), []);

  const land = useEffectEvent(() => {
    ground();
    const sheet = sheetRef.current?.parentElement;
    const card = flownRef.current;
    const done = () => {
      if (card) {
        delete card.dataset.away;
        const fastener = shownFastener(card);
        if (fastener?.dataset.off !== undefined) {
          void secure(fastener, card).then(() => soundManager.play('fastener-on'));
        }
      }
      safeToRemove?.();
    };
    if (!sheet || !card?.isConnected || !visibleCard(slug)) {
      done();
      return;
    }
    const flight = fly({ sheet, face: card, from: boxOf(card, rotationOf(card)), content: sheetContent(sheet), back: true });
    flightRef.current = flight;
    // Left in place on landing so the sheet does not flash full size before it unmounts.
    void flight.finished.then(() => {
      if (flightRef.current === flight) done();
    });
  });

  const stayOpen = useEffectEvent(() => {
    ground();
    const card = flownRef.current;
    if (card) {
      delete card.dataset.away;
      card.querySelectorAll<HTMLElement>('[data-fastener]').forEach(reset);
    }
    flownRef.current = null;
  });

  useEffect(() => {
    const returning = isPresent && !presentRef.current;
    presentRef.current = isPresent;
    if (!isPresent) land();
    else if (returning) stayOpen();
  }, [isPresent]);

  // Always restore the wall card if the sheet unmounts before landing completes (e.g. route change, swap,
  // or safety timer). StrictMode replays this cleanup while the sheet stays connected, so guard on isConnected.
  useEffect(() => {
    const article = sheetRef.current;
    return () => {
      window.requestAnimationFrame(() => {
        const card = flownRef.current;
        if (article?.isConnected || !card) return;
        delete card.dataset.away;
        card.querySelectorAll<HTMLElement>('[data-fastener]').forEach(reset);
      });
    };
  }, []);

  return { sheetRef, takeoffFinishedRef };
}

export default function ProjectModal({ project, onClose }: ProjectModalProps) {
  const titleId = useId();
  return (
    <Modal
      isOpen={project !== null}
      onClose={onClose}
      className="project-modal font-hand"
      ariaLabelledBy={titleId}
      backdropClassName="bg-black/60"
      exitDurationMs={FLIGHT.backMs + 40}
    >
      {/* Keyed so switching projects (voice can) resets the video and carousel state. */}
      {project ? <ProjectSheet key={project.slug} project={project} titleId={titleId} onClose={onClose} /> : null}
    </Modal>
  );
}

function ProjectSheet({ project, titleId, onClose }: { project: ProjectRecord; titleId: string; onClose: () => void }) {
  const highlightsId = useId();
  const { sheetRef, takeoffFinishedRef } = useCardFlight(project.slug);
  const { externalLink, selection, tap } = useAppHaptics();
  const reducedMotion = useEffectiveReducedMotion();
  const masterVolume = useMasterVolume();
  const soundsMuted = useSoundsMuted();
  const volume = soundsMuted ? 0 : masterVolume;
  const videoSources = getProjectVideoSources(project);
  const hasVideo = videoSources !== null;

  const videoRef = useRef<HTMLVideoElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const carouselRef = useRef<MediaCarouselHandle>(null);
  const mutedRef = useRef(true);
  const volumeRef = useRef(volume);
  // Bumped by every play/pause request so a late play() promise cannot override a newer one.
  const playGeneration = useRef(0);
  const [muted, setMutedState] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const allowAutoplay = useSyncExternalStore(EMPTY_SUBSCRIBE, canAutoplayPreviewVideo, () => true);
  // Reduced motion or Save-Data/lite never autoplays: the poster waits behind a play button.
  const [showPlay, setShowPlay] = useState(() => reducedMotion || !allowAutoplay);
  const showPlayButton = showPlay || (!isPlaying && (reducedMotion || !allowAutoplay));
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
  }, []);

  const handleCopyCaseStudyLink = useCallback(async () => {
    selection();
    const url = `${SITE.url}/projects/${project.slug}`;
    if (typeof navigator === 'undefined' || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard access can be denied in non-secure contexts; ignore quietly.
    }
  }, [project.slug, selection]);

  const play = useCallback(async (): Promise<boolean> => {
    const video = videoRef.current;
    if (!video) return false;
    const generation = ++playGeneration.current;
    video.muted = mutedRef.current;
    video.volume = volumeRef.current;
    try {
      await video.play();
    } catch {
      // Autoplay can be blocked; fall back to a manual play affordance.
      if (generation === playGeneration.current) setShowPlay(true);
      return false;
    }
    if (generation !== playGeneration.current) return false;
    setShowPlay(false);
    return true;
  }, []);

  const pause = useCallback((showButton: boolean) => {
    const video = videoRef.current;
    if (!video) return false;
    playGeneration.current += 1;
    video.pause();
    if (showButton) setShowPlay(true);
    return true;
  }, []);

  const setMuted = useCallback((next: boolean) => {
    const video = videoRef.current;
    if (!video) return false;
    selection();
    mutedRef.current = next;
    video.muted = next;
    setMutedState(next);
    return true;
  }, [selection]);

  useEffect(() => {
    volumeRef.current = volume;
    if (videoRef.current) videoRef.current.volume = volume;
  }, [volume]);

  // Switching projects in an open dialog unmounts the focused control; keep focus inside the dialog.
  useEffect(() => {
    if (document.activeElement === document.body) closeRef.current?.focus();
  }, []);

  const autoplay = useEffectEvent(() => {
    if (reducedMotion || !allowAutoplay) return;
    const takeoff = takeoffFinishedRef.current;
    if (!takeoff) {
      void play();
      return;
    }
    const generation = playGeneration.current;
    void takeoff.then(() => {
      if (generation === playGeneration.current && videoRef.current?.isConnected) {
        void play();
      }
    });
  });

  // The video is slide 0: it plays once takeoff finishes (so decode never competes with card flight)
  // and pauses automatically when scrolled out of view.
  useEffect(() => {
    autoplay();
    const video = videoRef.current;
    let observer: IntersectionObserver | undefined;
    if (video && typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver((entries) => {
        if (!entries[0]?.isIntersecting && !video.paused) {
          video.pause();
        }
      }, { threshold: 0.1 });
      observer.observe(video);
    }
    return () => {
      observer?.disconnect();
      playGeneration.current += 1;
      video?.pause();
    };
  }, []);

  const handleSlideChange = useCallback((index: number) => {
    if (index === 0) {
      if (!reducedMotion && canAutoplayPreviewVideo()) void play();
      else setShowPlay(true);
      return;
    }
    pause(false);
  }, [pause, play, reducedMotion]);

  const onVideoControl = useEffectEvent((event: Event) => {
    if (event.defaultPrevented) return;
    const action = (event as CustomEvent<ControlProjectVideoEventDetail>).detail?.action;
    if (!action) return;
    if (action === 'play') {
      carouselRef.current?.goTo(0);
      // Claimed now; the result settles once video.play() does.
      attachSiteActionResult(event, play().then((played): SiteToolResult => (played
        ? { ok: true, spokenText: 'Playing the preview.', data: { action, nextAction: 'Want me to mute or pause it?' } }
        : { ok: false, spokenText: 'I could not play that preview.', errorCode: VIDEO_UNAVAILABLE })));
      return;
    }
    if (action === 'pause') {
      attachSiteActionResult(event, pause(true)
        ? { ok: true, spokenText: 'Paused the preview.', data: { action, nextAction: 'Want me to play it again?' } }
        : { ok: false, spokenText: 'I could not pause that preview.', errorCode: VIDEO_UNAVAILABLE });
      return;
    }
    const mute = action === 'mute';
    attachSiteActionResult(event, setMuted(mute)
      ? { ok: true, spokenText: mute ? 'Muted the preview.' : 'Unmuted the preview.', data: { action } }
      : { ok: false, spokenText: `I could not ${action} that preview.`, errorCode: VIDEO_UNAVAILABLE });
  });

  useEffect(() => {
    if (!hasVideo) return;
    const unregister = registerSiteActionHost('project-video');
    const handler = (event: Event) => onVideoControl(event);
    window.addEventListener(CONTROL_PROJECT_VIDEO_EVENT, handler);
    return () => {
      unregister();
      window.removeEventListener(CONTROL_PROJECT_VIDEO_EVENT, handler);
    };
  }, [hasVideo]);

  const slides: MediaSlide[] = [];
  if (videoSources) {
    slides.push({
      key: 'video',
      label: 'preview video',
      content: (
        <>
          <video
            ref={videoRef}
            muted
            loop
            playsInline
            onPlay={() => { setIsPlaying(true); setShowPlay(false); }}
            onPause={() => { setIsPlaying(false); setShowPlay(true); }}
            preload="none"
            poster={getProjectThumbnail(project)}
            className="h-full w-full object-cover"
          >
            {videoSources.map((source) => <source key={source.src} src={source.src} type={source.type} />)}
          </video>
          {showPlayButton ? (
            <button
              type="button"
              onClick={() => { tap(); void play(); }}
              aria-label={`Play ${project.name} preview video`}
              data-clickable
              className="project-video-play focus-ring"
              style={{ zIndex: Z_INDEX.content }}
            >
              <span>
                <Play size={18} fill="currentColor" aria-hidden="true" />
                Play preview
              </span>
            </button>
          ) : null}
          <div className="project-video-controls" style={{ zIndex: Z_INDEX.crease }}>
            <button
              type="button"
              onClick={() => { tap(); if (videoRef.current?.paused) void play(); else pause(true); }}
              aria-label={isPlaying ? 'Pause preview video' : 'Play preview video'}
              data-clickable
              className="project-media-control focus-ring"
            >
              {isPlaying ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
            </button>
            <button
              type="button"
              onClick={() => setMuted(!mutedRef.current)}
              aria-label={muted ? 'Unmute video' : 'Mute video'}
              data-clickable
              className="project-media-control focus-ring"
            >
              {muted ? <VolumeX size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
            </button>
          </div>
        </>
      ),
    });
  }
  slides.push({
    key: 'image',
    label: 'still image',
    content: (
      <Image
        src={project.image}
        alt={`${project.name} preview`}
        fill
        unoptimized
        className="object-cover"
      />
    ),
  });

  return (
    <>
      <span aria-hidden="true" data-tape-strip className="project-sheet-tape" style={TAPE_STYLE_DECOR} />
      <article
        ref={sheetRef}
        className="project-sheet note-material"
        data-accent={project.accent}
        data-site-context="project-preview"
        data-site-project={project.slug}
      >
        <div className="project-sheet-close-bar">
          <button ref={closeRef} type="button" onClick={onClose} className="project-sheet-close focus-ring" aria-label="Close project" data-clickable>
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <div className="project-sheet-media">
          <div className="project-sheet-media-frame">
            <MediaCarousel ref={carouselRef} slides={slides} label={`${project.name} media`} onActiveChange={handleSlideChange} />
          </div>
        </div>
        <h2 id={titleId} className="project-sheet-title ink-heavy">{project.name}</h2>
        <p className="project-sheet-meta font-body">
          {project.role}, {project.year}{project.duration === 'Ongoing' ? ' to now' : `, ${project.duration}`}
        </p>
        <p className="project-sheet-details font-body"><MarkedText text={project.details} /></p>
        {project.highlights.length > 0 ? (
          <section aria-labelledby={highlightsId}>
            <h3 id={highlightsId} className="project-sheet-subtitle">Highlights</h3>
            <ul className="project-sheet-highlights font-body">
              {project.highlights.map((highlight) => <li key={highlight}>{highlight}</li>)}
            </ul>
          </section>
        ) : null}
        <ul className="project-sheet-stack font-code" aria-label="Tech stack">
          {project.stack.map((tech) => <li key={tech}>{tech}</li>)}
        </ul>
        <div className="project-sheet-actions">
          {project.demo ? (
            <a href={project.demo} target="_blank" rel="noopener noreferrer" onClick={externalLink} className="project-sheet-demo focus-ring" data-clickable>
              <span aria-hidden="true" data-tape-strip style={TAPE_STYLE_DECOR} />
              Try the live demo{NEW_TAB}
            </a>
          ) : null}
          <a
            href={project.link}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => { externalLink(); unlockSticker('repo-hunter'); }}
            className="project-sheet-source focus-ring"
            data-clickable
          >
            {project.linkLabel ?? 'Source code'}{NEW_TAB}
          </a>
          <Link
            href={`/projects/${project.slug}`}
            prefetch={false}
            onClick={() => { tap(); }}
            className="project-sheet-source inline-flex items-center gap-1 focus-ring"
            data-clickable
          >
            Full case study
            <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
          <button
            type="button"
            onClick={() => { void handleCopyCaseStudyLink(); }}
            className="project-sheet-source inline-flex items-center gap-1.5 focus-ring"
            data-clickable
            aria-label={`Copy link to ${project.name} case study`}
          >
            {copied ? <Check size={15} aria-hidden="true" /> : <Link2 size={15} aria-hidden="true" />}
            <span>{copied ? 'copied ~' : 'Copy link'}</span>
          </button>
          <span className="sr-only" role="status" aria-live="polite">
            {copied ? 'Link copied to clipboard' : ''}
          </span>
        </div>
        <div className="mt-4 flex flex-wrap items-center">
          <AskAiButton
            topic="projects"
            source="generic"
            focus={{ kind: 'project', id: project.slug }}
            chatPrompt={`Walk me through ${project.name}`}
            label={`Ask AI Dhruv about ${project.name}`}
            onBeforeAction={(mode) => {
              // Leaving the wall unmounts the sheet. A concurrent history.back() would cancel the chat link.
              if (mode === 'voice' || window.location.pathname === '/chat') onClose();
            }}
          />
        </div>
      </article>
    </>
  );
}
