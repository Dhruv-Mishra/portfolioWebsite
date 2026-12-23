"use client";

import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, Check, Link2 } from 'lucide-react';
import Link from '@/components/RouteLink';
import { unlockSticker } from '@/hooks/useStickers';
import { TAPE_STYLE_DECOR } from '@/lib/constants';
import { useAppHaptics } from '@/lib/haptics';
import { SITE } from '@/lib/links';
import type { ProjectRecord } from '@/lib/projects';

const COPIED_MS = 1800;
const NEW_TAB = <span className="sr-only"> (opens in a new tab)</span>;

function CopyLinkButton({ project }: { project: ProjectRecord }) {
  const { selection } = useAppHaptics();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  const copy = async () => {
    selection();
    try {
      await navigator.clipboard.writeText(`${SITE.url}/projects/${project.slug}`);
    } catch {
      return; // Clipboard access can be missing or denied.
    }
    setCopied(true);
    clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCopied(false), COPIED_MS);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => { void copy(); }}
        className="project-sheet-source focus-ring"
        data-clickable
        aria-label={`Copy link to ${project.name} case study`}
      >
        {copied ? <Check size={15} aria-hidden="true" /> : <Link2 size={15} aria-hidden="true" />}
        {copied ? 'copied ~' : 'Copy link'}
      </button>
      <span className="sr-only" role="status">{copied ? 'Link copied to clipboard' : ''}</span>
    </>
  );
}

/** Demo, source and share links, shared by the expanded note and the case-study page. */
export default function ProjectActions({ project, linkCaseStudy = false }: { project: ProjectRecord; linkCaseStudy?: boolean }) {
  const { externalLink, tap } = useAppHaptics();
  return (
    <div className="project-sheet-actions font-hand">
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
      {linkCaseStudy ? (
        <Link href={`/projects/${project.slug}`} prefetch={false} onClick={tap} className="project-sheet-source focus-ring" data-clickable>
          Full case study
          <ArrowUpRight size={15} aria-hidden="true" />
        </Link>
      ) : null}
      <CopyLinkButton project={project} />
    </div>
  );
}
