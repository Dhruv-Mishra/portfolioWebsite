"use client";

import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { Pause, Play, Volume2, VolumeX } from 'lucide-react';
import { useEffectiveReducedMotion } from '@/hooks/useEffectiveReducedMotion';
import { useMasterVolume, useSoundsMuted } from '@/hooks/useStickers';
import { Z_INDEX } from '@/lib/designTokens';
import { useAppHaptics } from '@/lib/haptics';
import { canAutoplayPreviewVideo } from '@/lib/networkHints';
import { getProjectThumbnail, type getProjectVideoSources, type ProjectRecord } from '@/lib/projects';
import {
  CONTROL_PROJECT_VIDEO_EVENT,
  attachSiteActionResult,
  readProjectSlugFromSearch,
  registerSiteActionHost,
  type ControlProjectVideoEventDetail,
} from '@/lib/siteActionEvents';
import type { SiteToolResult } from '@/lib/siteTools';

const EMPTY_SUBSCRIBE = () => () => {};

interface PreviewProps {
  project: ProjectRecord;
  sources: NonNullable<ReturnType<typeof getProjectVideoSources>>;
  active: boolean;
  reveal: () => void;
  takeoff?: RefObject<Promise<void> | null>;
}

export default function ProjectPreview({ project, sources, active, reveal, takeoff }: PreviewProps) {
  const { selection, tap } = useAppHaptics();
  const reduced = useEffectiveReducedMotion();
  const autoplay = useSyncExternalStore(EMPTY_SUBSCRIBE, canAutoplayPreviewVideo, () => true);
  const master = useMasterVolume();
  const volume = useSoundsMuted() ? 0 : master;
  const ref = useRef<HTMLVideoElement>(null);
  const generation = useRef(0);
  const revealing = useRef(false);
  const [muted, setMuted] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [showPlay, setShowPlay] = useState(false);

  useEffect(() => {
    if (ref.current) ref.current.volume = volume;
  }, [volume]);

  async function play(video: HTMLVideoElement) {
    const request = ++generation.current;
    try {
      await video.play();
    } catch {
      if (request === generation.current) setShowPlay(true);
      return false;
    }
    return request === generation.current;
  }

  function pause(video: HTMLVideoElement, showButton = true) {
    generation.current++;
    video.pause();
    if (showButton) setShowPlay(true);
  }

  function mute(video: HTMLVideoElement, value: boolean) {
    selection();
    video.muted = value;
    setMuted(value);
  }

  const start = useEffectEvent(async (video: HTMLVideoElement) => {
    // A voice command already started playback while the carousel was moving.
    if (revealing.current) {
      revealing.current = false;
      return;
    }
    if (reduced || !autoplay) return;
    const request = generation.current;
    if (takeoff?.current) await takeoff.current;
    if (request === generation.current && video.paused) void play(video);
  });

  useEffect(() => {
    const video = ref.current;
    if (!video || !active) return;
    void start(video);
    const observer = typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(([entry]) => {
          if (!entry.isIntersecting && !video.paused) video.pause();
        }, { threshold: 0.1 })
      : null;
    observer?.observe(video);
    return () => {
      observer?.disconnect();
      pause(video, false);
    };
  }, [active]);

  const control = useEffectEvent(async (video: HTMLVideoElement, action: ControlProjectVideoEventDetail['action']): Promise<SiteToolResult> => {
    if (action === 'play') {
      if (!active) {
        revealing.current = true;
        reveal();
      }
      if (!await play(video)) {
        return { ok: false, spokenText: 'Could not start the preview. Try the Play button.', errorCode: 'project-video-unavailable' };
      }
    } else if (action === 'pause') {
      pause(video);
    } else {
      mute(video, action === 'mute');
    }
    return { ok: true, spokenText: '', data: { action, slug: project.slug, paused: video.paused, muted: video.muted } };
  });

  useEffect(() => {
    // History changes synchronously, but React may still be showing the previous project's video.
    const ready = () => {
      const video = ref.current;
      const target = readProjectSlugFromSearch(window.location?.search);
      return !!video && (!target || target === project.slug) && !video.closest?.('[data-presence-state="exiting"]');
    };
    const handler = (event: Event) => {
      const video = ref.current;
      const action = (event as CustomEvent<ControlProjectVideoEventDetail>).detail?.action;
      if (event.defaultPrevented || !action || !video || !ready()) return;
      attachSiteActionResult(event, control(video, action));
    };
    // Registration synchronously wakes commands queued while this preview was mounting.
    window.addEventListener(CONTROL_PROJECT_VIDEO_EVENT, handler);
    const unregister = registerSiteActionHost('project-video', ready);
    return () => {
      unregister();
      window.removeEventListener(CONTROL_PROJECT_VIDEO_EVENT, handler);
    };
  }, [project.slug]);

  return (
    <>
      <video
        ref={ref}
        muted={muted}
        loop
        playsInline
        onPlay={() => { setPlaying(true); setShowPlay(false); }}
        onPause={() => { setPlaying(false); setShowPlay(true); }}
        preload="none"
        poster={getProjectThumbnail(project)}
        className="h-full w-full object-cover"
      >
        {sources.map((source) => <source key={source.src} src={source.src} type={source.type} />)}
      </video>
      {active && (showPlay || (!playing && (reduced || !autoplay))) ? (
        <button type="button" onClick={() => { tap(); if (ref.current) void play(ref.current); }}
          aria-label={`Play ${project.name} preview video`} data-clickable
          className="project-video-play focus-ring" style={{ zIndex: Z_INDEX.content }}>
          <span><Play size={18} fill="currentColor" aria-hidden="true" />Play preview</span>
        </button>
      ) : null}
      {active ? (
        <div className="project-video-controls" style={{ zIndex: Z_INDEX.crease }}>
          <button type="button" onClick={() => {
            const video = ref.current;
            if (!video) return;
            tap();
            if (video.paused) void play(video);
            else pause(video);
          }} aria-label={playing ? 'Pause preview video' : 'Play preview video'} data-clickable className="project-media-control focus-ring">
            {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
          </button>
          <button type="button" onClick={() => { if (ref.current) mute(ref.current, !ref.current.muted); }}
            aria-label={muted ? 'Unmute video' : 'Mute video'} data-clickable className="project-media-control focus-ring">
            {muted ? <VolumeX size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
          </button>
        </div>
      ) : null}
    </>
  );
}
