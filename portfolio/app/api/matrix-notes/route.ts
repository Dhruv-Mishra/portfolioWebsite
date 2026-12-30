// app/api/matrix-notes/route.ts — Matrix-notes submission + listing API.
//
// Mirrors the guestbook route on the same notes table (`lib/notes.server.ts`), under its own `matrix` kind.
//
// Auth gate:
//   Both methods verify the signed HttpOnly access cookie before doing any
//   other work. Unauthorized requests receive an empty 404 so the API does
//   not reveal whether the hidden route exists. POST retains origin checks,
//   transient IP rate limiting, honeypot handling, and strict validation.

import { NextRequest } from 'next/server';
import { readJsonObjectOrError } from '@/lib/boundedJson.server';
import { createServerRateLimiter, getClientIP } from '@/lib/serverRateLimit';
import { validateOrigin } from '@/lib/validateOrigin';
import { getApprovedNotes, saveNote } from '@/lib/notes.server';
import { GUESTBOOK_LIMITS } from '@/lib/designTokens';
import type { GuestbookEntry } from '@/lib/guestbook';
import { MATRIX_FILLER_NOTES } from '@/lib/matrixFillerNotes';
import {
  MATRIX_NOTES_ACCESS_COOKIE,
  verifyMatrixNotesAccessToken,
} from '@/lib/matrixNotesAccess.server';

export const runtime = 'nodejs';

// ─── Rate limiter: 3 submissions per 10 min per IP ──────────────────────
// Same budget as the guestbook — a human posting thoughtfully won't hit it,
// but spam / automated floods get cut off early.
const matrixNotesRateLimiter = createServerRateLimiter({
  maxRequests: 3,
  windowMs: 600_000,
  maxTrackedIPs: 200,
  cleanupInterval: 30,
});
const MAX_MATRIX_NOTES_BODY_BYTES = 4_000;

// ─── Validation helpers ─────────────────────────────────────────────────
const URL_PATTERN = /(?:https?:\/\/|www\.)/i;

interface SubmissionBody {
  message?: unknown;
  name?: unknown;
  website?: unknown;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function hasMatrixNotesAccess(request: NextRequest): boolean {
  return verifyMatrixNotesAccessToken(
    request.cookies.get(MATRIX_NOTES_ACCESS_COOKIE)?.value,
  );
}

function notFoundResponse(): Response {
  return new Response(null, {
    status: 404,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

// ─── POST /api/matrix-notes — new entry submission ──────────────────────
export async function POST(request: NextRequest) {
  try {
    if (!hasMatrixNotesAccess(request)) return notFoundResponse();

    const originError = validateOrigin(request, { requireOrigin: true });
    if (originError) return originError;

    const ip = getClientIP(request);

    const { limited, retryAfter } = matrixNotesRateLimiter.check(ip);
    if (limited) {
      return Response.json(
        { error: `Whoa, let the matrix catch up. Try again in ${retryAfter}s.` },
        { status: 429, headers: { 'Retry-After': String(retryAfter) } },
      );
    }

    const body = await readJsonObjectOrError<SubmissionBody>(request, MAX_MATRIX_NOTES_BODY_BYTES);
    if (body instanceof Response) return body;

    // Honeypot — non-empty `website` → silent success (bot signature).
    if (asString(body.website).trim().length > 0) {
      return Response.json({ success: true });
    }

    // Validate message. Same shape + limits as the guestbook.
    const rawMessage = asString(body.message);
    if (rawMessage.length > GUESTBOOK_LIMITS.maxMessageLength) {
      return Response.json({ error: 'Message too long.' }, { status: 400 });
    }
    const message = rawMessage.trim();
    if (!message || message.length < GUESTBOOK_LIMITS.minMessageLength) {
      return Response.json(
        { error: `Message must be at least ${GUESTBOOK_LIMITS.minMessageLength} characters.` },
        { status: 400 },
      );
    }
    if (URL_PATTERN.test(message)) {
      return Response.json(
        { error: 'Links are not allowed in matrix notes.' },
        { status: 400 },
      );
    }

    // Validate name.
    const submittedName = asString(body.name);
    if (submittedName.length > GUESTBOOK_LIMITS.maxNameLength) {
      return Response.json({ error: 'Name too long.' }, { status: 400 });
    }
    const rawName = submittedName.trim();
    const name = rawName.replace(/\r?\n/g, ' ').replace(/^@+/, '').trim();
    if (name && name.length < GUESTBOOK_LIMITS.minNameLength) {
      return Response.json(
        { error: `Name must be at least ${GUESTBOOK_LIMITS.minNameLength} characters, or leave it blank.` },
        { status: 400 },
      );
    }
    if (name && URL_PATTERN.test(name)) {
      return Response.json(
        { error: 'Links are not allowed in matrix notes.' },
        { status: 400 },
      );
    }

    try {
      await saveNote({ kind: 'matrix', message, name });
    } catch (err) {
      console.error('[matrix-notes] saveNote failed:', err);
      return Response.json(
        { error: 'The transmission glitched. Try again.' },
        { status: 502 },
      );
    }

    return Response.json({ success: true });
  } catch (err) {
    console.error('[matrix-notes] POST error:', err);
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// ─── GET /api/matrix-notes — list approved entries (merged w/ filler) ────
//
// Returns the approved matrix-notes entries merged with the in-character
// filler notes (newest first). Used by the `/matrix-notes` page which
// fetches this client-side after the server page verifies access. This
// endpoint repeats verification so direct listing requests remain denied.
//
// Cache: no-store. The wall is low-traffic and the moderator-approved
// surface should always be fresh. Cloudflare will still honor the
// Cache-Control header for intermediate caches if we ever add one.
export async function GET(request: NextRequest) {
  if (!hasMatrixNotesAccess(request)) return notFoundResponse();

  // The seeded filler notes still make a wall when storage is unavailable, and an error would leak that the route exists.
  const approved = await getApprovedNotes('matrix', { cache: 'no-store' }).catch(() => []);
  // Merge + sort newest first. Filler IDs are negative so they never
  // collide with stored note IDs.
  const entries = [...approved, ...MATRIX_FILLER_NOTES].sort((a, b) => {
    const ta = new Date(a.createdAt).getTime();
    const tb = new Date(b.createdAt).getTime();
    return tb - ta;
  });

  return Response.json(
    { entries } satisfies { entries: GuestbookEntry[] },
    {
      headers: {
        'Cache-Control': 'private, no-store',
      },
    },
  );
}
