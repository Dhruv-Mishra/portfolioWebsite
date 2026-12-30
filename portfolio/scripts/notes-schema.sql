-- Visitor notes in Cloudflare D1: lib/notes.server.ts reads and writes this one table.
CREATE TABLE IF NOT EXISTS notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK (kind IN ('guestbook', 'matrix', 'feedback')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined')),
  name TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL,
  sketch TEXT,
  category TEXT,
  contact TEXT,
  page TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  -- Unguessable, and only ever sent to Dhruv: whoever holds it can approve or decline the note.
  review_key TEXT NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS notes_wall ON notes (kind, status, created_at DESC);
