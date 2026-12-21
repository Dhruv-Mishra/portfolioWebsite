"use client";

import { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { Check, ExternalLink, Film, Image as ImageIcon, Link2 } from 'lucide-react';
import { unlockSticker } from '@/hooks/useStickers';
import { TAPE_STYLE_DECOR } from '@/lib/constants';
import ProjectPreview from '@/components/projects/ProjectPreview';
import { useAppHaptics } from '@/lib/haptics';
import { SITE } from '@/lib/links';
import { getProjectVideoSources, type ProjectRecord } from '@/lib/projects';

interface ProjectCaseStudyMediaProps {
  project: ProjectRecord;
}

const NEW_TAB = <span className="sr-only"> (opens in a new tab)</span>;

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
  const { externalLink, selection } = useAppHaptics();
  const videoSources = getProjectVideoSources(project);
  const hasVideo = videoSources !== null;

  const [view, setView] = useState<MediaView>(hasVideo ? 'video' : 'image');
  const [copied, setCopied] = useState(false);

  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => {
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
  }, []);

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
            <div hidden={view !== 'video'} className="h-full w-full">
              <ProjectPreview project={project} sources={videoSources} active={view === 'video'} reveal={() => setView('video')} />
            </div>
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
