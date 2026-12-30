import type { CSSProperties } from 'react';
import Link from '@/components/RouteLink';
import { ArrowRight } from 'lucide-react';
import { TAPE_CLIP_PATH } from '@/lib/constants';
import { formatLabNoteDate } from '@/lib/labNotes';
import { loadLabNotes } from '@/lib/labNotes.server';
import { pageMetadata } from '@/lib/pageMetadata';
import Lettering from '@/components/ui/Lettering';
import title from '@/components/ui/titles/notes.json';
import './notes.css';

export const dynamic = 'force-static';

const PAGE_STYLE = { '--tape-clip': TAPE_CLIP_PATH } as CSSProperties;

export const metadata = pageMetadata({
  title: 'Engineering Notes: Voice AI, Next.js, Azure | Dhruv Mishra',
  description:
    'Lab notebook teardowns on interruptible Gemini Live voice agents, sub-400ms Next.js hosting on 1 GB VMs, and high-scale Azure backend engineering.',
  path: '/notes',
  markdown: '/notes.md',
});

export default function NotesPage() {
  const notes = loadLabNotes();

  return (
    <div className="notes-shell" style={PAGE_STYLE}>
      <header className="notes-header">
        <h1><Lettering title={title} /></h1>
        <p className="notes-subtitle">
          What broke, what I tried, and what stuck.
        </p>
        <p className="notes-meta-bar">
          <span>
            {notes.length} {notes.length === 1 ? 'note' : 'notes'}
          </span>
          <span aria-hidden="true">·</span>
          <a
            href="/notes.md"
            className="note-inline-link focus-ring"
          >
            raw markdown (/notes.md)
          </a>
        </p>
      </header>

      <section aria-label="Engineering notes list" className="notes-list">
        {notes.map((note) => (
          <Link
            key={note.slug}
            href={`/notes/${note.slug}`}
            data-hover-tilt
            className="notes-card sheet-material focus-ring"
          >
            <div className="notes-card-eyebrow">
              <time dateTime={note.date}>{formatLabNoteDate(note.date)}</time>
              <span aria-hidden="true">·</span>
              <span>{note.readingTime}</span>
            </div>
            <h2 className="notes-card-title">{note.title}</h2>
            <p className="notes-card-summary">{note.summary}</p>
            {note.tags.length > 0 ? (
              <div className="notes-tags" aria-label="Topics">
                {note.tags.map((tag) => (
                  <span key={tag} className="notes-tag">
                    #{tag}
                  </span>
                ))}
              </div>
            ) : null}
            <span className="notes-card-cta">
              <span>read note</span>
              <ArrowRight size={16} aria-hidden="true" className="notes-card-arrow" />
            </span>
          </Link>
        ))}
      </section>
    </div>
  );
}
