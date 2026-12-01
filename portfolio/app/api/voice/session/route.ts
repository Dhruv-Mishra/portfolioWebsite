import { NextRequest } from 'next/server';
import { BoundedJsonError, readJsonObjectOrError } from '@/lib/boundedJson.server';
import { createServerRateLimiter, getClientIP } from '@/lib/serverRateLimit';
import { parseVoiceSessionRequest } from '@/lib/voiceAgentProtocol';
import { mintVoiceSession } from '@/lib/voiceSession.server';
import { parseVoiceClientSnapshot } from '@/lib/voiceClientSnapshot';
import { validateOrigin } from '@/lib/validateOrigin';

export const runtime = 'nodejs';

const limiter = createServerRateLimiter({
  maxRequests: 8,
  windowMs: 300_000,
  maxTrackedIPs: 300,
  cleanupInterval: 40,
});

interface SessionBody {
  lowNetwork?: unknown;
  snapshot?: unknown;
}

export async function POST(request: NextRequest) {
  const originError = validateOrigin(request, { requireOrigin: true });
  if (originError) return originError;

  const { limited, retryAfter } = limiter.check(getClientIP(request));
  if (limited) {
    return Response.json(
      { error: `Voice session is warming up. Try again in ${retryAfter}s.` },
      { status: 429, headers: { 'Cache-Control': 'private, no-store', 'Retry-After': String(retryAfter) } },
    );
  }

  const body = await readJsonObjectOrError<SessionBody>(request, 2_048)
    .catch(() => new BoundedJsonError('invalid-json', 400).toResponse());
  if (body instanceof Response) return body;

  const parsed = parseVoiceSessionRequest(body);

  try {
    const session = await mintVoiceSession({
      snapshot: parseVoiceClientSnapshot(body?.snapshot),
      lowNetwork: parsed.lowNetwork,
      signal: request.signal,
    });
    return Response.json(session, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (error) {
    console.error('[voice-session] mint failed', error);
    return Response.json(
      { error: 'Unable to start voice session.', code: 'mint-failed' },
      { status: 503, headers: { 'Cache-Control': 'private, no-store' } },
    );
  }
}
