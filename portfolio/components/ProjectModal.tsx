"use client";
import { ArrowUpRight, Check, Link2, X } from 'lucide-react';
import { useCallback, useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from 'react';
import { usePresence } from '@/components/ui/Presence';
import Image from 'next/image';
import Link from '@/components/RouteLink';
import MediaCarousel, { type MediaCarouselHandle, type MediaSlide } from '@/components/MediaCarousel';
import { AskAiButton } from '@/components/ui/AskAiButton';
import { MarkedText } from '@/components/ui/MarkedText';
import { Modal } from '@/components/ui/Modal';
import { useEffectiveReducedMotion } from '@/hooks/useEffectiveReducedMotion';
import { useSitePrefs } from '@/hooks/useSitePrefs';
import { unlockSticker } from '@/hooks/useStickers';
import { TAPE_STYLE_DECOR } from '@/lib/constants';
import ProjectPreview from '@/components/projects/ProjectPreview';
import { release, reset, secure, shownFastener } from '@/lib/fasteners';
import { boxOf, FLIGHT, fly, rotationOf, type Flight } from '@/lib/flight';
import { useAppHaptics } from '@/lib/haptics';
import { soundManager } from '@/lib/soundManager';
import { SITE } from '@/lib/links';
import { getProjectVideoSources, type ProjectRecord } from '@/lib/projects';
import '@/components/projects/projects.css';

interface ProjectModalProps {
  /** null hides the dialog. */
  project: ProjectRecord | null;
  onClose: () => void;
}

const NEW_TAB = <span className="sr-only"> (opens in a new tab)</span>;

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
  const videoSources = getProjectVideoSources(project);
  const [slide, setSlide] = useState(0);
  const closeRef = useRef<HTMLButtonElement>(null);
  const carouselRef = useRef<MediaCarouselHandle>(null);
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

  // Switching projects in an open dialog unmounts the focused control; keep focus inside the dialog.
  useEffect(() => {
    if (document.activeElement === document.body) closeRef.current?.focus();
  }, []);

  const slides: MediaSlide[] = [];
  if (videoSources) {
    slides.push({
      key: 'video',
      label: 'preview video',
      content: (
        <ProjectPreview project={project} sources={videoSources} active={slide === 0}
          reveal={() => carouselRef.current?.goTo(0)} takeoff={takeoffFinishedRef} />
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
            <MediaCarousel ref={carouselRef} slides={slides} label={`${project.name} media`} onActiveChange={setSlide} />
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
              if (mode === 'chat' && window.location.pathname === '/chat') onClose();
            }}
          />
        </div>
      </article>
    </>
  );
}
