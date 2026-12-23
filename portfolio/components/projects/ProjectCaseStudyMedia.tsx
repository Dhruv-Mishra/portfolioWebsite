"use client";

import { useState } from 'react';
import Image from 'next/image';
import { Film, Image as ImageIcon } from 'lucide-react';
import ProjectPreview from '@/components/projects/ProjectPreview';
import { useAppHaptics } from '@/lib/haptics';
import { getProjectVideoSources, type ProjectRecord } from '@/lib/projects';

interface ProjectCaseStudyMediaProps {
  project: ProjectRecord;
}

type MediaView = 'video' | 'image';

export default function ProjectCaseStudyMedia({ project }: ProjectCaseStudyMediaProps) {
  const { selection } = useAppHaptics();
  const videoSources = getProjectVideoSources(project);
  const [view, setView] = useState<MediaView>(videoSources ? 'video' : 'image');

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

      {videoSources ? (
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
    </div>
  );
}
