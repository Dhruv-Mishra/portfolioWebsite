import { NextRequest } from 'next/server';
import { createServerRateLimiter, getClientIP } from '@/lib/serverRateLimit';
import { getVoiceHealthStatus } from '@/lib/voiceSession.server';
import { validateOrigin } from '@/lib/validateOrigin';

export const runtime = 'nodejs';

const voiceHealthRateLimiter = createServerRateLimiter({
  maxRequests: 60,
  windowMs: 60_000,
  maxTrackedIPs: 256,
  cleanupInterval: 32,
});

export async function GET(request: NextRequest) {
  const originError = validateOrigin(request);
  if (originError) return originError;

  const { limited, retryAfter } = voiceHealthRateLimiter.check(getClientIP(request));
  if (limited) {
    return Response.json(
      { error: 'Too many requests' },
      { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': String(retryAfter) } },
    );
  }

  return Response.json(getVoiceHealthStatus(), {
    headers: { 'Cache-Control': 'no-store' },
  });
}
