import type { Metadata } from 'next';
import { refresh } from 'next/cache';
import { notFound } from 'next/navigation';
import { GuestbookNote } from '@/components/GuestbookNote';
import { findNoteForReview, setNoteStatus, type NoteStatus } from '@/lib/notes.server';

/**
 * Where the "new note" email leads. The link only shows the note; deciding takes a press, because mail scanners open
 * links on their own.
 */
export const metadata: Metadata = {
  title: 'Review a note',
  robots: { index: false, follow: false },
  referrer: 'same-origin',
};

const STATUS_TEXT: Record<NoteStatus, string> = {
  pending: 'Waiting for you. Only you can see it.',
  approved: 'Approved. It shows on the wall within a minute.',
  declined: 'Declined. It stays off the wall.',
};

const BUTTON = 'patch press focus-ring relative inline-flex min-h-11 items-center bg-note-paper px-6 py-2 font-hand text-lg text-[var(--note-ink)] shadow-sticker disabled:opacity-50';

async function decide(formData: FormData): Promise<void> {
  'use server';
  await setNoteStatus(String(formData.get('key')), formData.get('status') === 'approved' ? 'approved' : 'declined');
  refresh();
}

export default async function ReviewNotePage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const note = await findNoteForReview(key);
  if (!note) notFound();

  return (
    <div className="mx-auto max-w-md px-4 pb-8 pt-2 text-center">
      <h1 className="font-hand ink-heavy text-[length:var(--t-h2)] text-[var(--c-heading)]">
        {note.kind === 'matrix' ? 'A note for the Matrix wall' : 'A note for the guestbook'}
      </h1>
      <p role="status" className="mb-10 mt-2 font-hand text-lg text-[var(--c-ink-muted)]">{STATUS_TEXT[note.status]}</p>
      <GuestbookNote entry={note.entry} index={0} />
      <form action={decide} className="mt-8 flex justify-center gap-5">
        <input type="hidden" name="key" value={key} />
        <button name="status" value="approved" disabled={note.status === 'approved'} className={BUTTON}>Approve</button>
        <button name="status" value="declined" disabled={note.status === 'declined'} className={BUTTON}>Decline</button>
      </form>
    </div>
  );
}
