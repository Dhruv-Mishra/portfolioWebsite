import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';

const mintVoiceSessionMock = vi.hoisted(() => vi.fn());
const consoleErrorMock = vi.hoisted(() => vi.fn());
const getRelevantFactContextMock = vi.hoisted(() => vi.fn());

vi.mock('@/lib/serverRateLimit', () => ({
  createServerRateLimiter: vi.fn(() => ({
    check: vi.fn(() => ({ limited: false, retryAfter: 0 })),
  })),
  getClientIP: vi.fn(() => '127.0.0.1'),
}));

vi.mock('@/lib/validateOrigin', () => ({
  validateOrigin: vi.fn(() => null),
}));

vi.mock('@/lib/voiceSession.server', () => ({
  mintVoiceSession: mintVoiceSessionMock,
}));

vi.mock('@/lib/factRetrieval.server', () => ({
  getRelevantFactContext: getRelevantFactContextMock,
}));

import { POST } from '@/app/api/voice/session/route';
import { POST as factsPOST } from '@/app/api/voice/facts/route';

function sessionRequest(body: Record<string, unknown>, signal?: AbortSignal): NextRequest {
  const payload = JSON.stringify(body);
  return new Request('https://whoisdhruv.com/api/voice/session', {
    method: 'POST',
    headers: {
      origin: 'https://whoisdhruv.com',
      'content-type': 'application/json',
      'content-length': String(Buffer.byteLength(payload)),
    },
    body: payload,
    signal,
  }) as unknown as NextRequest;
}

describe('/api/voice/session', () => {
  beforeEach(() => {
    mintVoiceSessionMock.mockReset();
    mintVoiceSessionMock.mockResolvedValue({
      token: 'token-1',
      expiresAt: '2099-01-01T00:00:00.000Z',
      newSessionExpiresAt: '2099-01-01T00:01:00.000Z',
      setup: {
        modelLabel: 'native-live',
        voiceLabel: 'male',
        inputSampleRate: 16_000,
        outputSampleRate: 24_000,
        greetOnConnect: true,
        lowNetwork: false,
        welcomeGreeting: 'Welcome.',
        welcomeHint: 'Try saying open projects.',
      },
    });
    consoleErrorMock.mockReset();
    vi.spyOn(console, 'error').mockImplementation(consoleErrorMock);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('forwards low-network and snapshot context when minting a session', async () => {
    const response = await POST(sessionRequest({
      lowNetwork: true,
      snapshot: { route: '/projects' },
    }));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    await expect(response.json()).resolves.toMatchObject({ token: 'token-1' });
    expect(mintVoiceSessionMock).toHaveBeenCalledWith({
      lowNetwork: true,
      snapshot: expect.objectContaining({ route: '/projects' }),
      signal: expect.any(AbortSignal),
    });
    expect(consoleErrorMock).not.toHaveBeenCalled();
  });

  it('forwards a disconnect during token minting', async () => {
    const caller = new AbortController();
    mintVoiceSessionMock.mockImplementation(({ signal }: { signal: AbortSignal }) => new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(new Error('Aborted')), { once: true });
    }));
    const request = sessionRequest({}, caller.signal);
    const pending = POST(request);
    await vi.waitFor(() => expect(mintVoiceSessionMock).toHaveBeenCalledOnce());
    caller.abort();

    const response = await pending;

    expect(mintVoiceSessionMock).toHaveBeenCalledWith(expect.objectContaining({ signal: request.signal }));
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({ code: 'mint-failed' });
  });
});

describe('/api/voice/facts context efficiency', () => {
  it('returns retrieved facts exactly once, with no duplicate spoken script', async () => {
    const facts = 'Cropio makes portrait headshots. '.repeat(30);
    getRelevantFactContextMock.mockResolvedValueOnce(facts);
    const response = await factsPOST(sessionRequest({ query: 'Cropio' }));
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload).toEqual({ ok: true, spokenText: '', data: { facts } });
    expect(JSON.stringify(payload).length).toBeLessThan(facts.length + 100);
    expect(getRelevantFactContextMock).toHaveBeenLastCalledWith('Cropio', { limit: 6, includeAnchors: false });
  });

  it('reports an empty retrieval without inventing a pending follow-up', async () => {
    getRelevantFactContextMock.mockResolvedValueOnce('');
    const response = await factsPOST(sessionRequest({ query: 'unknown project' }));
    await expect(response.json()).resolves.toEqual({
      ok: true, spokenText: 'No matching facts found.', data: { facts: '' },
    });
  });
});

describe.each([
  ['facts', factsPOST],
  ['session', POST],
] as const)('/api/voice/%s body errors', (_name, handler) => {
  beforeEach(() => {
    mintVoiceSessionMock.mockClear();
    getRelevantFactContextMock.mockClear();
  });

  it('returns 400 when the request was aborted before its body was read', async () => {
    const controller = new AbortController();
    controller.abort();

    const response = await handler(sessionRequest({}, controller.signal));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'Invalid JSON body' });
    expect(mintVoiceSessionMock).not.toHaveBeenCalled();
    expect(getRelevantFactContextMock).not.toHaveBeenCalled();
  });

  it('returns 400 when the body stream fails', async () => {
    const request = new Request('https://whoisdhruv.com/api/voice/test', {
      method: 'POST',
      headers: { 'content-length': '2' },
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.error(new Error('Connection lost'));
        },
      }),
      duplex: 'half',
    } as RequestInit & { duplex: 'half' }) as unknown as NextRequest;

    const response = await handler(request);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'Invalid JSON body' });
    expect(mintVoiceSessionMock).not.toHaveBeenCalled();
    expect(getRelevantFactContextMock).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, '{}', 411],
    ['2049', '{}', 413],
    ['1', '{', 400],
    ['2', '[]', 400],
    ['4', 'null', 400],
  ] as const)('preserves validation status %s / %s -> %s', async (contentLength, body, status) => {
    const request = new Request('https://whoisdhruv.com/api/voice/test', {
      method: 'POST',
      headers: contentLength === undefined ? undefined : { 'content-length': contentLength },
      body,
    }) as unknown as NextRequest;

    const response = await handler(request);

    expect(response.status).toBe(status);
    expect(mintVoiceSessionMock).not.toHaveBeenCalled();
    expect(getRelevantFactContextMock).not.toHaveBeenCalled();
  });
});
