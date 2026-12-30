import 'server-only';

import { randomBytes } from 'node:crypto';
import type { GuestbookEntry } from '@/lib/guestbook';
import { PERSONAL_LINKS, SITE } from '@/lib/links';

/**
 * Visitor notes (guestbook, matrix wall, feedback) in a private Cloudflare D1 database, reached over its HTTP API.
 * A new note is stored as pending and emailed to Dhruv; wall notes carry a private link to approve or decline them.
 * The table is scripts/notes-schema.sql.
 */

export type NoteKind = 'guestbook' | 'matrix' | 'feedback';
export type NoteStatus = 'pending' | 'approved' | 'declined';

export interface NewNote {
  kind: NoteKind;
  message: string;
  name?: string;
  sketch?: string;
  category?: string;
  contact?: string;
  page?: string;
}

export const NOTES_TIMEOUT_MS = 10_000;

const REVIEW_KEY = /^[\w-]{43}$/;
const WALL_LIMIT = 100;
const ENTRY_COLUMNS = 'id, name, message, sketch, created_at';

interface EntryRow {
  id: number;
  name: string;
  message: string;
  sketch: string | null;
  created_at: string;
}

async function callCloudflare<T>(path: string, body: unknown, init?: RequestInit): Promise<T> {
  const account = process.env.NOTES_ACCOUNT_ID?.trim();
  const token = process.env.NOTES_API_TOKEN?.trim();
  if (!account || !token) throw new Error('Notes storage is not configured');

  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(NOTES_TIMEOUT_MS),
    ...init,
  });
  if (!response.ok) throw new Error(`Cloudflare ${path.split('/')[0]} request failed (${response.status})`);
  return ((await response.json()) as { result: T }).result;
}

async function query<Row>(sql: string, params: (string | null)[], init?: RequestInit): Promise<Row[]> {
  const database = process.env.NOTES_DATABASE_ID?.trim();
  if (!database) throw new Error('Notes storage is not configured');
  const [statement] = await callCloudflare<{ results: Row[] }[]>(`d1/database/${database}/query`, { sql, params }, init);
  return statement.results;
}

function toEntry({ id, name, message, sketch, created_at }: EntryRow): GuestbookEntry {
  return { id, name, message, createdAt: created_at, ...(sketch ? { sketch } : {}) };
}

/** Stores a note, then emails it. The email is never awaited: a note that is saved has succeeded. */
export async function saveNote(note: NewNote): Promise<void> {
  const reviewKey = randomBytes(32).toString('base64url');
  await query(
    'INSERT INTO notes (kind, name, message, sketch, category, contact, page, review_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    [note.kind, note.name ?? '', note.message, note.sketch ?? null, note.category ?? null, note.contact ?? null, note.page ?? null, reviewKey],
  );
  void emailNote(note, reviewKey).catch((error) => console.error(`[notes] email for a new ${note.kind} note failed:`, error));
}

async function emailNote(note: NewNote, reviewKey: string): Promise<void> {
  const { host } = new URL(SITE.url);
  const from = note.name || 'someone anonymous';
  const details = note.kind === 'feedback'
    ? [`Category: ${note.category}`, `Page: ${note.page}`, `Contact: ${note.contact || 'not given'}`]
    : [
        `Signed: ${from}`,
        ...(note.sketch ? ['It comes with a doodle.'] : []),
        '',
        `Approve or decline it: ${(process.env.SITE_URL?.trim() || SITE.url).replace(/\/+$/, '')}/guestbook/review/${reviewKey}`,
      ];
  await callCloudflare('email/sending/send', {
    to: PERSONAL_LINKS.email.replace('mailto:', ''),
    from: { address: `notes@${host}`, name: host },
    subject: note.kind === 'feedback' ? `New feedback: ${note.category}` : `New ${note.kind} note from ${from}`,
    text: [note.message, '', ...details].join('\n'),
  });
}

/** Approved notes for a wall, newest first. Throws when storage is unavailable, so a failure never looks like an empty wall. */
export async function getApprovedNotes(
  kind: Exclude<NoteKind, 'feedback'>,
  cache: Pick<RequestInit, 'cache' | 'next'> = { next: { revalidate: 60 } },
): Promise<GuestbookEntry[]> {
  const rows = await query<EntryRow>(
    `SELECT ${ENTRY_COLUMNS} FROM notes WHERE kind = ? AND status = 'approved' ORDER BY created_at DESC LIMIT ${WALL_LIMIT}`,
    [kind],
    cache,
  );
  return rows.map(toEntry);
}

export interface ReviewedNote {
  entry: GuestbookEntry;
  kind: NoteKind;
  status: NoteStatus;
}

/** The note a review link points at, or null when the key matches nothing. */
export async function findNoteForReview(reviewKey: string): Promise<ReviewedNote | null> {
  if (!REVIEW_KEY.test(reviewKey)) return null;
  const [row] = await query<EntryRow & { kind: NoteKind; status: NoteStatus }>(
    `SELECT ${ENTRY_COLUMNS}, kind, status FROM notes WHERE review_key = ? AND kind != 'feedback'`,
    [reviewKey],
    { cache: 'no-store' },
  );
  return row ? { entry: toEntry(row), kind: row.kind, status: row.status } : null;
}

export async function setNoteStatus(reviewKey: string, status: Exclude<NoteStatus, 'pending'>): Promise<void> {
  if (!REVIEW_KEY.test(reviewKey)) return;
  await query("UPDATE notes SET status = ? WHERE review_key = ? AND kind != 'feedback'", [status, reviewKey]);
}
