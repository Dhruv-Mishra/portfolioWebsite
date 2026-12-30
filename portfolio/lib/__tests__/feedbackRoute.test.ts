import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/feedback/route';
import { LAYOUT_TOKENS } from '@/lib/designTokens';
import { stubNotesCloudflare } from './helpers/notesCloudflare';

vi.mock('@/lib/serverRateLimit', () => ({
  createServerRateLimiter: () => ({ check: () => ({ limited: false }) }),
  getClientIP: () => '192.0.2.10',
}));

let cloudflare: ReturnType<typeof stubNotesCloudflare>;
function request(body: Record<string, unknown>) {
  const json = JSON.stringify({ category: 'idea', message: 'A helpful idea', ...body });
  return new NextRequest('https://whoisdhruv.com/api/feedback', {
    method: 'POST',
    headers: {
      origin: 'https://whoisdhruv.com',
      'content-type': 'application/json',
      'content-length': String(Buffer.byteLength(json)),
      'x-real-ip': '203.0.113.99',
    },
    body: json,
  });
}

beforeEach(() => { cloudflare = stubNotesCloudflare(); });
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('feedback', () => {
  it.each([
    { message: {} }, { message: ['hello'] }, { message: 12345 }, { message: null },
    { contact: {} }, { contact: ['handle'] }, { contact: 12345 }, { contact: null },
    { message: 'x'.repeat(LAYOUT_TOKENS.maxMessageLength + 1) },
    { contact: 'x'.repeat(LAYOUT_TOKENS.contactMaxLength + 1) },
  ])('rejects malformed or oversized fields: %j', async (body) => {
    const response = await POST(request(body));
    expect(response.status).toBe(400);
    expect(await response.json()).toHaveProperty('error');
    expect(cloudflare.fetchMock).not.toHaveBeenCalled();
  });

  it('stores fields at their limits in full, and emails them', async () => {
    const message = 'x'.repeat(LAYOUT_TOKENS.maxMessageLength);
    const contact = 'y'.repeat(LAYOUT_TOKENS.contactMaxLength);
    expect((await POST(request({ message, contact, page: '/projects' }))).status).toBe(200);
    expect(cloudflare.rows()).toMatchObject([{ kind: 'feedback', status: 'pending', category: 'idea', message, contact, page: '/projects' }]);
    expect(cloudflare.emails[0].text).toContain(message);
    expect(cloudflare.emails[0].text).toContain(contact);
    expect(cloudflare.emails[0].text).not.toContain('/review/');
  });

  it('keeps nothing about the visitor beyond what they chose to send', async () => {
    await POST(request({ theme: 'dark', viewport: '1920x1080', userAgent: 'Sensitive Browser Fingerprint' }));
    expect(cloudflare.rows()).toMatchObject([{ name: '', contact: null, page: 'Unknown' }]);
    expect(JSON.stringify([cloudflare.rows(), cloudflare.emails])).not.toMatch(/Fingerprint|1920x1080|203\.0\.113\.99/);
  });

  it('asks the visitor to try again when storage is down', async () => {
    cloudflare.fetchMock.mockResolvedValue(new Response(null, { status: 500 }));
    const response = await POST(request({}));
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: expect.stringMatching(/try again/i) });
  });
});
