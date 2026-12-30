// app/api/feedback/route.ts — stores visitor feedback and emails it to Dhruv
import { NextRequest } from 'next/server';
import { readJsonObjectOrError } from '@/lib/boundedJson.server';
import { createServerRateLimiter, getClientIP } from '@/lib/serverRateLimit';
import { RATE_LIMIT_CONFIG } from '@/lib/llmConfig';
import { validateOrigin } from '@/lib/validateOrigin';
import { saveNote } from '@/lib/notes.server';
import { LAYOUT_TOKENS } from '@/lib/designTokens';

export const runtime = 'nodejs';

const feedbackRateLimiter = createServerRateLimiter({ ...RATE_LIMIT_CONFIG.feedback, maxTrackedIPs: 200, cleanupInterval: 30 });
const MAX_FEEDBACK_BODY_BYTES = 8_000;

// ─── Validation ─────────────────────────────────────────────────────────
const VALID_CATEGORIES = ['bug', 'idea', 'kudos', 'other'] as const;
type FeedbackCategory = typeof VALID_CATEGORIES[number];

interface FeedbackBody {
  category: FeedbackCategory;
  message?: unknown;
  contact?: unknown;
  page?: string;
}

export async function POST(request: NextRequest) {
  try {
    // Block cross-origin requests
    const originError = validateOrigin(request, { requireOrigin: true });
    if (originError) return originError;

    const ip = getClientIP(request);

    const { limited, retryAfter } = feedbackRateLimiter.check(ip);
    if (limited) {
      return Response.json(
        { error: `Too many feedback submissions. Try again in ${Math.ceil(retryAfter / 60)} minutes.` },
        { status: 429, headers: { 'Retry-After': String(retryAfter) } },
      );
    }

    const body = await readJsonObjectOrError<FeedbackBody>(request, MAX_FEEDBACK_BODY_BYTES);
    if (body instanceof Response) return body;

    // Validate category
    if (!body.category || !VALID_CATEGORIES.includes(body.category)) {
      return Response.json({ error: 'Invalid category' }, { status: 400 });
    }

    // Validate message
    if (typeof body.message !== 'string') {
      return Response.json({ error: 'Message must be a string' }, { status: 400 });
    }
    if (body.message.length > LAYOUT_TOKENS.maxMessageLength) {
      return Response.json({ error: `Message must be ${LAYOUT_TOKENS.maxMessageLength} characters or fewer` }, { status: 400 });
    }
    if (body.contact !== undefined && typeof body.contact !== 'string') {
      return Response.json({ error: 'Contact must be a string' }, { status: 400 });
    }
    if (typeof body.contact === 'string' && body.contact.length > LAYOUT_TOKENS.contactMaxLength) {
      return Response.json({ error: `Contact must be ${LAYOUT_TOKENS.contactMaxLength} characters or fewer` }, { status: 400 });
    }
    const message = body.message.trim();
    if (!message || message.length < LAYOUT_TOKENS.minMessageLength) {
      return Response.json({ error: `Message must be at least ${LAYOUT_TOKENS.minMessageLength} characters` }, { status: 400 });
    }

    const contact = body.contact?.trim() || undefined;
    const rawPage = String(body.page || 'Unknown').trim().slice(0, 200);
    const page = rawPage.startsWith('/') ? rawPage : 'Unknown';

    try {
      await saveNote({ kind: 'feedback', category: body.category, message, contact, page });
    } catch (err) {
      console.error('[feedback] saveNote failed:', err);
      return Response.json({ error: 'Failed to submit feedback. Please try again later.' }, { status: 502 });
    }
    return Response.json({ success: true, message: 'Feedback submitted successfully!' });
  } catch (err) {
    console.error('Feedback API error:', err);
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  }
}
