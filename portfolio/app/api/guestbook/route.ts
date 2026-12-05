// app/api/guestbook/route.ts — Guestbook submission + listing API.
//
// POST creates a `guestbook-pending` GitHub issue for Dhruv to review.
// GET lists `guestbook-approved` entries for client-side fetch (the wall page SSRs via
// `getApprovedEntries()` directly, but this endpoint exists for future use / revalidation).

import { NextRequest } from 'next/server';
import { readJsonObjectOrError } from '@/lib/boundedJson.server';
import { createServerRateLimiter, getClientIP } from '@/lib/serverRateLimit';
import { validateOrigin } from '@/lib/validateOrigin';
import {
  createPendingIssue,
  resolveGuestbookRepo,
  resolveGuestbookToken,
} from '@/lib/guestbook.server';
import { getApprovedNotes } from '@/lib/notes.server';
import { GUESTBOOK_LIMITS } from '@/lib/designTokens';
import { encodeGuestbookSketch, parseGuestbookSketch } from '@/lib/guestbookSketch';

export const runtime = 'nodejs';

// ─── Rate limiter: 3 submissions per 10 min per IP ──────────────────────
const guestbookRateLimiter = createServerRateLimiter({
  maxRequests: 3,
  windowMs: 600_000,
  maxTrackedIPs: 200,
  cleanupInterval: 30,
});
const MAX_GUESTBOOK_BODY_BYTES = 6_000;

// ─── Validation helpers ─────────────────────────────────────────────────
const URL_PATTERN = /(?:https?:\/\/|www\.)/i;

interface SubmissionBody {
  message?: unknown;
  name?: unknown;
  sketch?: unknown;
  website?: unknown;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

// ─── POST /api/guestbook — new entry submission ─────────────────────────
export async function POST(request: NextRequest) {
  try {
    const originError = validateOrigin(request, { requireOrigin: true });
    if (originError) return originError;

    const ip = getClientIP(request);

    const { limited, retryAfter } = guestbookRateLimiter.check(ip);
    if (limited) {
      return Response.json(
        { error: `Whoa, let Dhruv catch up. Try again in ${retryAfter}s.` },
        { status: 429, headers: { 'Retry-After': String(retryAfter) } },
      );
    }

    const body = await readJsonObjectOrError<SubmissionBody>(request, MAX_GUESTBOOK_BODY_BYTES);
    if (body instanceof Response) return body;

    // Honeypot — non-empty `website` → silent success (bot signature).
    if (asString(body.website).trim().length > 0) {
      return Response.json({ success: true });
    }

    // Validate message.
    const message = asString(body.message).trim();
    if (!message || message.length < GUESTBOOK_LIMITS.minMessageLength) {
      return Response.json({ error: `Message must be at least ${GUESTBOOK_LIMITS.minMessageLength} characters.` }, { status: 400 });
    }
    if (message.length > GUESTBOOK_LIMITS.maxMessageLength) {
      return Response.json({ error: `Message must be ${GUESTBOOK_LIMITS.maxMessageLength} characters or fewer.` }, { status: 400 });
    }
    if (URL_PATTERN.test(message)) {
      return Response.json({ error: 'Links are not allowed in guestbook entries.' }, { status: 400 });
    }

    // Validate name.
    const rawNameInput = asString(body.name).trim();
    if (rawNameInput.length > GUESTBOOK_LIMITS.maxNameLength) {
      return Response.json({ error: `Name must be ${GUESTBOOK_LIMITS.maxNameLength} characters or fewer.` }, { status: 400 });
    }
    const name = rawNameInput.replace(/\r?\n/g, ' ').replace(/^@+/, '').trim();
    if (name && name.length < GUESTBOOK_LIMITS.minNameLength) {
      return Response.json({ error: `Name must be at least ${GUESTBOOK_LIMITS.minNameLength} characters, or leave it blank.` }, { status: 400 });
    }
    if (name && URL_PATTERN.test(name)) {
      return Response.json({ error: 'Links are not allowed in guestbook entries.' }, { status: 400 });
    }

    // Validate optional mini-sketch.
    let sketch: string | undefined;
    if (body.sketch !== undefined && body.sketch !== null) {
      if (typeof body.sketch !== 'string') {
        return Response.json({ error: 'Invalid sketch format.' }, { status: 400 });
      }
      const rawSketch = body.sketch.trim();
      if (rawSketch.length > 0) {
        const parsedSketch = parseGuestbookSketch(rawSketch);
        if (!parsedSketch) {
          return Response.json({ error: 'Invalid sketch format.' }, { status: 400 });
        }
        sketch = encodeGuestbookSketch(parsedSketch);
      }
    }

    // Ensure env is configured before hitting GitHub.
    if (!resolveGuestbookRepo() || !resolveGuestbookToken()) {
      console.error('[guestbook] Missing GITHUB_GUESTBOOK_TOKEN/REPO (or fallback FEEDBACK_*) env vars');
      return Response.json({ error: 'Guestbook not configured' }, { status: 500 });
    }

    try {
      await createPendingIssue({ message, name, ip, sketch });
    } catch (err) {
      console.error('[guestbook] createPendingIssue failed:', err);
      return Response.json(
        { error: 'The pin fell out — try again.' },
        { status: 502 },
      );
    }

    return Response.json({ success: true });
  } catch (err) {
    console.error('[guestbook] POST error:', err);
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// ─── GET /api/guestbook — list approved entries ─────────────────────────
const LIST_CACHE_HEADERS = {
  'Cache-Control': 'public, max-age=60, s-maxage=600, stale-while-revalidate=3600',
  'CDN-Cache-Control': 'public, s-maxage=600, stale-while-revalidate=3600',
};

const guestbookGetRateLimiter = createServerRateLimiter({ maxRequests: 60, windowMs: 60_000 });

export async function GET(request?: NextRequest) {
  const { limited, retryAfter } = guestbookGetRateLimiter.check(request ? getClientIP(request) : 'unknown');
  if (limited) {
    return Response.json(
      { error: `Rate limited. Try again in ${retryAfter} seconds.` },
      { status: 429, headers: { 'Retry-After': String(retryAfter) } },
    );
  }
  const repo = resolveGuestbookRepo();
  const token = resolveGuestbookToken();
  if (!repo || !token) {
    return Response.json(
      { error: 'Guestbook not configured' },
      { status: 503 },
    );
  }

  try {
    const entries = await getApprovedNotes('guestbook', { cacheMode: 'no-store' });
    return Response.json({ entries }, { headers: LIST_CACHE_HEADERS });
  } catch (err) {
    console.error('[guestbook] GET error:', err);
    return Response.json(
      { error: 'Failed to load guestbook entries.' },
      { status: 503 },
    );
  }
}
