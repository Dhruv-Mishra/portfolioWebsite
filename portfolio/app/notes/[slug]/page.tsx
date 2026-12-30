import type { CSSProperties } from 'react';
import type { Metadata } from 'next';
import Link from '@/components/RouteLink';
import { notFound } from 'next/navigation';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { NoteReadingProgress } from '@/components/notes/NoteReadingProgress';
import { AskAiButton } from '@/components/ui/AskAiButton';
import { NoteTape } from '@/components/ui/NoteTape';
import { TAPE_CLIP_PATH } from '@/lib/constants';
import {
  formatLabNoteDate,
  type LabNote,
  type LabNoteBlock,
  type LabNoteInlineSegment,
} from '@/lib/labNotes';
import { getLabNoteBySlug, getLabNoteSlugs, loadLabNotes } from '@/lib/labNotes.server';
import { SITE } from '@/lib/links';
import { pageMetadata } from '@/lib/pageMetadata';
import { PROJECT_ACTIONS } from '@/lib/projectCatalog';
import { AUTHOR_LD, breadcrumbLd, graphLd } from '@/lib/structuredData';
import '../notes.css';

export const dynamic = 'force-static';
export const dynamicParams = false;

const PAGE_STYLE = { '--tape-clip': TAPE_CLIP_PATH } as CSSProperties;

interface NotePageProps {
  params: Promise<{ slug: string }>;
}

export function generateStaticParams(): Array<{ slug: string }> {
  return getLabNoteSlugs().map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: NotePageProps): Promise<Metadata> {
  const { slug } = await params;
  const note = getLabNoteBySlug(slug);
  if (!note) {
    return pageMetadata({
      title: 'Note Not Found',
      description: 'This engineering note does not exist.',
      path: '/notes',
    });
  }

  return pageMetadata({
    title: note.title,
    description: note.summary,
    path: `/notes/${note.slug}`,
    article: { publishedTime: note.date, tags: note.tags },
    image: { url: `/notes/${note.slug}/opengraph-image`, width: 1200, height: 630, alt: note.title },
  });
}

function buildNoteJsonLd(note: LabNote): string {
  const url = `${SITE.url}/notes/${note.slug}`;
  return graphLd(breadcrumbLd(['Engineering Notes', '/notes'], [note.title, `/notes/${note.slug}`]), {
    '@type': 'BlogPosting',
    headline: note.title,
    description: note.summary,
    url,
    mainEntityOfPage: url,
    image: `${url}/opengraph-image`,
    datePublished: note.date,
    author: AUTHOR_LD,
    keywords: note.tags,
    inLanguage: 'en',
  });
}

function renderInlineSegments(segments: readonly LabNoteInlineSegment[]) {
  return segments.map((segment, index) => {
    switch (segment.type) {
      case 'bold':
        return <strong key={index}>{segment.text}</strong>;
      case 'code':
        return (
          <code key={index} className="note-inline-code">
            {segment.text}
          </code>
        );
      case 'link': {
        const isExternal = segment.href.startsWith('http://') || segment.href.startsWith('https://');
        if (isExternal) {
          return (
            <a
              key={index}
              href={segment.href}
              target="_blank"
              rel="noopener noreferrer"
              className="note-inline-link focus-ring"
            >
              {segment.label}
            </a>
          );
        }
        return (
          <Link key={index} href={segment.href} className="note-inline-link focus-ring">
            {segment.label}
          </Link>
        );
      }
      case 'text':
      default:
        return <span key={index}>{segment.text}</span>;
    }
  });
}

function renderBlock(block: LabNoteBlock, index: number) {
  switch (block.type) {
    case 'heading':
      return block.level === 2 ? (
        <h2 key={index} id={block.id} tabIndex={-1}>
          {block.text}
        </h2>
      ) : (
        <h3 key={index} id={block.id}>
          {block.text}
        </h3>
      );
    case 'paragraph':
      return <p key={index}>{renderInlineSegments(block.segments)}</p>;
    case 'list': {
      const ListTag = block.ordered ? 'ol' : 'ul';
      return (
        <ListTag key={index}>
          {block.items.map((itemSegments, itemIdx) => (
            <li key={itemIdx}>{renderInlineSegments(itemSegments)}</li>
          ))}
        </ListTag>
      );
    }
    case 'code':
      return (
        <div key={index} className="note-code-block focus-ring" role="region" tabIndex={0} aria-label={`${block.language || 'Text'} code sample`}>
          {block.language ? <div className="note-code-lang">{block.language}</div> : null}
          <pre>
            <code>{block.code}</code>
          </pre>
        </div>
      );
    case 'callout':
      return (
        <blockquote key={index} className="note-callout">
          {renderInlineSegments(block.segments)}
        </blockquote>
      );
  }
}

export default async function NoteDetailPage({ params }: NotePageProps) {
  const { slug } = await params;
  const notes = loadLabNotes();
  const currentIndex = notes.findIndex((entry) => entry.slug === slug);
  if (currentIndex < 0) {
    notFound();
  }

  const note = notes[currentIndex];
  const sections = note.blocks.filter(block => block.type === 'heading').filter(block => block.level === 2);
  const newerNote = currentIndex > 0 ? notes[currentIndex - 1] : null;
  const olderNote = currentIndex < notes.length - 1 ? notes[currentIndex + 1] : null;
  const relatedProject = note.project
    ? PROJECT_ACTIONS.find((project) => project.slug === note.project)
    : undefined;

  return (
    <div className="notes-shell" style={PAGE_STYLE}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: buildNoteJsonLd(note) }} />
      <NoteReadingProgress />
      <Link href="/notes" className="note-back-link focus-ring">
        <ArrowLeft size={16} aria-hidden="true" className="note-back-arrow" />
        <span>back to engineering notes</span>
      </Link>

      <div className="note-sheet-wrap">
        <NoteTape className="note-sheet-tape" />
        <article className="note-sheet sheet-material">
          <header className="note-article-header">
            <div className="notes-card-eyebrow">
              <time dateTime={note.date}>{formatLabNoteDate(note.date)}</time>
              <span aria-hidden="true">·</span>
              <span>{note.readingTime}</span>
            </div>
            <h1 className="note-article-title">{note.title}</h1>
            <p className="note-article-summary">{note.summary}</p>
            {sections.length > 1 ? (
              <details className="note-contents">
                <summary className="focus-ring">Jump to a section</summary>
                <nav aria-label="In this note">
                  {sections.map(section => (
                    <a key={section.id} href={`#${section.id}`} className="note-inline-link focus-ring">
                      {section.text}
                    </a>
                  ))}
                </nav>
              </details>
            ) : null}
          </header>

          <div className="note-prose">
            {note.blocks.map((block, index) => renderBlock(block, index))}
          </div>

          {note.tags.length > 0 ? (
            <div className="notes-tags" aria-label="Topics">
              {note.tags.map(tag => <span key={tag} className="notes-tag">#{tag}</span>)}
            </div>
          ) : null}

          <footer className="note-footer">
            <div className="mb-5">
              <AskAiButton
                topic="notes"
                source="generic"
                focus={{ kind: 'note', id: note.slug }}
                chatPrompt={`Tell me about your note "${note.title}"`}
                label="Ask about this note"
              />
            </div>
            {relatedProject ? (
              <div className="note-related-project">
                <div>
                  <p className="font-code text-xs text-[var(--c-ink-muted)]">RELATED PROJECT</p>
                  <p className="font-hand text-lg text-[var(--c-heading)]">{relatedProject.summary}</p>
                </div>
                <Link
                  href={`/projects/${relatedProject.slug}`}
                  prefetch={false}
                  className="note-inline-link note-related-link focus-ring font-hand text-lg"
                >
                  <span>read the case study</span>
                  <ArrowRight size={16} aria-hidden="true" className="note-related-arrow" />
                </Link>
              </div>
            ) : null}

            {(newerNote || olderNote) ? (
              <nav aria-label="More engineering notes" className="note-pager">
                {newerNote ? (
                  <Link href={`/notes/${newerNote.slug}`} className="note-pager-card focus-ring">
                    <span className="note-pager-dir">
                      <ArrowLeft size={14} aria-hidden="true" />
                      <span>newer note</span>
                    </span>
                    <span className="note-pager-title">{newerNote.title}</span>
                  </Link>
                ) : (
                  <div aria-hidden="true" />
                )}
                {olderNote ? (
                  <Link
                    href={`/notes/${olderNote.slug}`}
                    className="note-pager-card note-pager-card--next focus-ring"
                  >
                    <span className="note-pager-dir">
                      <span>older note</span>
                      <ArrowRight size={14} aria-hidden="true" />
                    </span>
                    <span className="note-pager-title">{olderNote.title}</span>
                  </Link>
                ) : null}
              </nav>
            ) : null}
          </footer>
        </article>
      </div>
    </div>
  );
}
