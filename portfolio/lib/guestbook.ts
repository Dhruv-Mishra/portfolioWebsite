/**
 * Guestbook — shared types + SSR-safe pure helpers.
 *
 * This module is import-safe from both client and server. It contains no
 * secret-accessing code and no I/O. Storage lives in `lib/notes.server.ts`.
 */

/** A single approved guestbook entry as rendered on the wall. */
export interface GuestbookEntry {
  /** Stable integer, hashed into rotation buckets. Notes older than the database keep their GitHub issue number. */
  id: number;
  /** Signer name (may be empty string → renders as "Anonymous"). */
  name: string;
  /** Message body (5–300 chars, stored as written). */
  message: string;
  /** ISO timestamp string. */
  createdAt: string;
  /** Optional quantized polyline doodle in compact wire format. */
  sketch?: string;
}

/** Payload sent to POST /api/guestbook. */
export interface GuestbookSubmission {
  message: string;
  name?: string;
  sketch?: string;
  website?: string;
}

/** Successful response from POST /api/guestbook. */
export interface GuestbookSubmitResponse {
  success: true;
}

/** Error response from POST /api/guestbook (rate-limit, validation, misconfig). */
export interface GuestbookErrorResponse {
  error: string;
}

// ─── Pure helpers ──────────────────────────────────────────────────────

/** Milliseconds in a single day — used by the 30-day relative-time cutoff. */
const MS_PER_DAY = 24 * 60 * 60 * 1000;

/** Hard cutoff (days) below which we show a relative timestamp ("3 days ago"). */
const RELATIVE_CUTOFF_DAYS = 30;

/**
 * Format a guestbook entry's createdAt for display.
 *
 * - If `< 30 days ago`: relative ("3 days ago", "1 hour ago") via Intl.RelativeTimeFormat.
 * - Otherwise: short absolute date ("Jan 5") via Intl.DateTimeFormat.
 *
 * Deterministic with respect to `now` (pass a fixed value in tests for stability).
 * Designed to be SSR-stable when both server and client pass the same `now` (not done by
 * default — for SSR we render the absolute fallback path when the age exceeds the cutoff,
 * which is itself deterministic). Relative-time rendering may differ across the hydration
 * boundary for very recent entries; that's acceptable for a low-churn wall.
 */
const RELATIVE_TIME_FORMAT = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
const SHORT_DATE_FORMAT = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' });

export function formatRelativeOrShort(createdAt: string, now: Date = new Date()): string {
  const created = new Date(createdAt);
  if (Number.isNaN(created.getTime())) return '';

  const diffMs = now.getTime() - created.getTime();
  const diffDays = diffMs / MS_PER_DAY;

  if (diffDays < RELATIVE_CUTOFF_DAYS && diffDays >= 0) {
    const rtf = RELATIVE_TIME_FORMAT;
    // Pick the largest unit that yields |value| >= 1, falling through progressively.
    const diffSec = Math.round(diffMs / 1000);
    const absSec = Math.abs(diffSec);

    if (absSec < 60) return rtf.format(-diffSec, 'second');
    const diffMin = Math.round(diffSec / 60);
    if (Math.abs(diffMin) < 60) return rtf.format(-diffMin, 'minute');
    const diffHour = Math.round(diffMin / 60);
    if (Math.abs(diffHour) < 24) return rtf.format(-diffHour, 'hour');
    const diffDay = Math.round(diffHour / 24);
    return rtf.format(-diffDay, 'day');
  }

  return SHORT_DATE_FORMAT.format(created);
}
