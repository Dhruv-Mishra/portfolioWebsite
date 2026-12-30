import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { vi } from 'vitest';

/** Stands in for Cloudflare: runs the real schema and SQL on an in-memory SQLite, and collects the emails sent. */
export function stubNotesCloudflare() {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync('scripts/notes-schema.sql', 'utf8'));
  const emails: { to: string; subject: string; text: string }[] = [];
  const fetchMock = vi.fn<typeof fetch>(async (url, init) => {
    const body = JSON.parse(String(init?.body));
    if (String(url).endsWith('/email/sending/send')) {
      emails.push(body);
      return Response.json({ result: {} });
    }
    const results = db.prepare(body.sql).all(...(body.params as SQLInputValue[]));
    return Response.json({ result: [{ results }] });
  });
  vi.stubGlobal('fetch', fetchMock);
  vi.stubEnv('NOTES_ACCOUNT_ID', 'account');
  vi.stubEnv('NOTES_DATABASE_ID', 'database');
  vi.stubEnv('NOTES_API_TOKEN', 'test-token');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  return { db, emails, fetchMock, rows: () => db.prepare('SELECT * FROM notes ORDER BY id').all() };
}
