"use client";

import { useCallback, useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from 'react';
import Image from 'next/image';
import { Check, ExternalLink, Film, Image as ImageIcon, Link2, Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { useEffectiveReducedMotion } from '@/hooks/useEffectiveReducedMotion';
import { unlockSticker, useMasterVolume, useSoundsMuted } from '@/hooks/useStickers';
import { TAPE_STYLE_DECOR } from '@/lib/constants';
import { Z_INDEX } from '@/lib/designTokens';
import { useAppHaptics } from '@/lib/haptics';
import { SITE } from '@/lib/links';
import { canAutoplayPreviewVideo } from '@/lib/networkHints';
import { getProjectThumbnail, getProjectVideoSources, type ProjectRecord } from '@/lib/projects';
import { cn } from '@/lib/utils';
import {
  CONTROL_PROJECT_VIDEO_EVENT,
  attachSiteActionResult,
  registerSiteActionHost,
  type ControlProjectVideoEventDetail,
} from '@/lib/siteActionEvents';
import type { SiteToolResult } from '@/lib/siteTools';

interface ProjectCaseStudyMediaProps {
  project: ProjectRecord;
}

const VIDEO_UNAVAILABLE = 'project-video-unavailable';
const NEW_TAB = <span className="sr-only"> (opens in a new tab)</span>;
const EMPTY_SUBSCRIBE = () => () => {};

type MediaView = 'video' | 'image';

async function copyShareUrl(url: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(url);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export default function ProjectCaseStudyMedia({ project }: ProjectCaseStudyMediaProps) {
  const { externalLink, selection, tap } = useAppHaptics();
  const reducedMotion = useEffectiveReducedMotion();
  const masterVolume = useMasterVolume();
  const soundsMuted = useSoundsMuted();
  const volume = soundsMuted ? 0 : masterVolume;
  const videoSources = getProjectVideoSources(project);
  const hasVideo = videoSources !== null;

  const [view, setView] = useState<MediaView>(hasVideo ? 'video' : 'image');
  const [muted, setMutedState] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const allowAutoplay = useSyncExternalStore(EMPTY_SUBSCRIBE, canAutoplayPreviewVideo, () => true);
  const [showPlay, setShowPlay] = useState(reducedMotion);
  const showPlayButton = showPlay || (!isPlaying && (reducedMotion || !allowAutoplay));
  const [copied, setCopied] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const mutedRef = useRef(true);
  const volumeRef = useRef(volume);
  const playGeneration = useRef(0);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const play = useCallback(async (): Promise<boolean> => {
    const video = videoRef.current;
    if (!video) return false;
    const generation = ++playGeneration.current;
    video.muted = mutedRef.current;
    video.volume = volumeRef.current;
    try {
      await video.play();
    } catch {
      if (generation === playGeneration.current) setShowPlay(true);
      return false;
    }
    if (generation !== playGeneration.current) return false;
    setShowPlay(false);
    return true;
  }, []);

  const pause = useCallback((showButton: boolean): boolean => {
    const video = videoRef.current;
    if (!video) return false;
    playGeneration.current += 1;
    video.pause();
    if (showButton) setShowPlay(true);
    return true;
  }, []);

  const setMuted = useCallback((next: boolean): boolean => {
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

  const autoplay = useEffectEvent(() => {
    if (!hasVideo || view !== 'video' || reducedMotion || !allowAutoplay) return;
    void play();
  });

  useEffect(() => {
    if (view !== 'video') {
      playGeneration.current += 1;
      videoRef.current?.pause();
      return;
    }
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
  }, [view]);

  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
  }, []);

  const onVideoControl = useEffectEvent((event: Event) => {
    if (event.defaultPrevented) return;
    const action = (event as CustomEvent<ControlProjectVideoEventDetail>).detail?.action;
    if (!action) return;
    if (action === 'play') {
      setView('video');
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

  const handleCopyLink = useCallback(async () => {
    selection();
    const shareUrl = `${SITE.url}/projects/${project.slug}`;
    const ok = await copyShareUrl(shareUrl);
    if (!ok) return;
    setCopied(true);
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopied(false), 1800);
  }, [project.slug, selection]);

  return (
    <div className="case-study-media-block">
      <div className="project-sheet-media">
        <div className="project-sheet-media-frame">
          {videoSources ? (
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
                className={cn('h-full w-full object-cover', view !== 'video' && 'hidden')}
              >
                {videoSources.map((source) => <source key={source.src} src={source.src} type={source.type} />)}
              </video>
              {view === 'video' && showPlayButton ? (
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
              {view === 'video' ? (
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
              ) : null}
            </>
          ) : null}
          {!videoSources || view === 'image' ? (
            <Image
              src={project.image}
              alt={`${project.name} screenshot`}
              fill
              unoptimized
              className="object-cover"
            />
          ) : null}
        </div>
      </div>

      {hasVideo ? (
        <div className="case-study-media-switcher font-hand" role="group" aria-label="Media view">
          <button
            type="button"
            onClick={() => { selection(); setView('video'); }}
            aria-pressed={view === 'video'}
            data-clickable
            className="case-study-toggle focus-ring"
          >
            <Film size={15} aria-hidden="true" />
            Preview video
          </button>
          <button
            type="button"
            onClick={() => { selection(); setView('image'); }}
            aria-pressed={view === 'image'}
            data-clickable
            className="case-study-toggle focus-ring"
          >
            <ImageIcon size={15} aria-hidden="true" />
            Still screenshot
          </button>
        </div>
      ) : null}

      <div className="project-sheet-actions case-study-actions font-hand">
        {project.demo ? (
          <a
            href={project.demo}
            target="_blank"
            rel="noopener noreferrer"
            onClick={externalLink}
            className="project-sheet-demo focus-ring"
            data-clickable
          >
            <span aria-hidden="true" data-tape-strip style={TAPE_STYLE_DECOR} />
            Try the live demo
            <ExternalLink size={15} className="ml-1.5" aria-hidden="true" />
            {NEW_TAB}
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
          {project.linkLabel ?? 'Source code'}
          <ExternalLink size={15} className="ml-1" aria-hidden="true" />
          {NEW_TAB}
        </a>
        <button
          type="button"
          onClick={() => { void handleCopyLink(); }}
          className="case-study-copy focus-ring"
          data-clickable
          aria-label={`Copy share link for ${project.name}`}
        >
          {copied ? <Check size={15} aria-hidden="true" /> : <Link2 size={15} aria-hidden="true" />}
          <span>{copied ? 'copied ~' : 'Copy link'}</span>
        </button>
        <span className="sr-only" role="status" aria-live="polite">
          {copied ? 'Link copied to clipboard' : ''}
        </span>
      </div>
    </div>
  );
}
