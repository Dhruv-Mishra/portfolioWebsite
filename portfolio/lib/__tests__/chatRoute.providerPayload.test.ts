import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest';
import type { NextRequest } from 'next/server';
import OpenAI from 'openai';

import type { ActionExecution } from '@/lib/actions';
import { signAssistantMessage, verifyAssistantMessage } from '@/lib/chatHistory.server';

type GroqCreate = (
  payload: Record<string, unknown>,
  options?: { signal?: AbortSignal },
) => Promise<{ choices: Array<{ message: { content: string }; finish_reason?: string }> }>;

type NvidiaStreamCreate = (
  payload: Record<string, unknown>,
  options?: { signal?: AbortSignal },
) => Promise<AsyncIterable<{ choices: Array<{ delta: { content: string } }> }>>;

const { buildPromptPartsMock, createProviderClientMock, getChatProvidersMock, getLocalAgentStatusMock, groqCreateMock, resolveChatIntentMock } = vi.hoisted(() => ({
  buildPromptPartsMock: vi.fn(async () => ({
    stable: 'stable system prompt',
    conditional: 'conditional system prompt',
  })),
  createProviderClientMock: vi.fn(),
  getChatProvidersMock: vi.fn(),
  getLocalAgentStatusMock: vi.fn(async () => ({ healthy: false, modelName: 'Local model', models: [] })),
  groqCreateMock: vi.fn<GroqCreate>(async () => ({
    choices: [{ message: { content: 'provider reply' } }],
  })),
  resolveChatIntentMock: vi.fn<() => unknown>(() => null),
}));

vi.mock('@/lib/chatActionRouter', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/chatActionRouter')>(),
  resolveChatIntent: resolveChatIntentMock,
}));

vi.mock('@/lib/chatContext.server', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/chatContext.server')>(),
  buildDhruvSystemPromptParts: buildPromptPartsMock,
}));

vi.mock('@/lib/serverRateLimit', () => ({
  createServerRateLimiter: vi.fn(() => ({
    check: vi.fn(() => ({ limited: false, retryAfter: 0 })),
  })),
  getClientIP: vi.fn(() => '127.0.0.1'),
}));

vi.mock('@/lib/validateOrigin', () => ({
  validateOrigin: vi.fn(() => null),
}));

vi.mock('@/lib/llmProviders.server', () => ({
  getChatProviders: getChatProvidersMock,
  createProviderClient: createProviderClientMock,
}));

vi.mock('@/lib/localAgentStatus.server', () => ({
  getLocalAgentStatus: getLocalAgentStatusMock,
}));

import { POST } from '@/app/api/chat/route';

const GROQ_PROVIDER = {
  kind: 'groq' as const,
  label: 'groq-primary',
  apiKey: 'test-key',
  baseURL: 'https://api.groq.com/openai/v1',
  model: 'qwen/qwen3.8-27b',
  modelId: 'qwen-3.8-27b' as const,
  supportsImages: true,
  imageInputOrder: 'text-first' as const,
  sampling: { temperature: 0.6, topP: 0.95, maxCompletionTokens: 384 },
};

const FALLBACK_PROVIDER = {
  kind: 'openai' as const,
  label: 'legacy-fallback',
  apiKey: 'fallback-key',
  baseURL: 'https://fallback.example/v1',
  model: 'fallback-model',
  supportsImages: false,
  sampling: { temperature: 0.6, maxTokens: 384 },
};

const NVIDIA_VISION_PROVIDER = {
  kind: 'nvidia' as const,
  label: 'nvidia-minimax',
  apiKey: 'nvidia-key',
  baseURL: 'https://integrate.api.nvidia.com/v1',
  model: 'minimaxai/minimax-m3.1-flash',
  modelId: 'minimax-m3.1-flash' as const,
  supportsImages: true,
  imageInputOrder: 'text-first' as const,
  sampling: {
    temperature: 0.6,
    maxTokens: 384,
    extraBody: { chat_template_kwargs: { thinking_mode: 'disabled' } },
  },
};

function createChatRequest(signal?: AbortSignal, payload: Record<string, unknown> = {}): NextRequest {
  const body = JSON.stringify({ messages: [{ role: 'user', content: 'Tell me about your work' }], ...payload });
  return new Request('http://localhost/api/chat', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'content-length': String(Buffer.byteLength(body)),
    },
    body,
    signal,
  }) as unknown as NextRequest;
}

function rejectWhenAborted(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    signal.addEventListener(
      'abort',
      () => reject(new DOMException('Provider aborted', 'AbortError')),
      { once: true },
    );
  });
}

function createNvidiaStream(content: string) {
  return (async function* () {
    const splitAt = Math.max(1, Math.floor(content.length / 2));
    yield { choices: [{ delta: { content: content.slice(0, splitAt) } }] };
    yield { choices: [{ delta: { content: content.slice(splitAt) } }] };
  })();
}

describe('chat route provider payload mapping', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resolveChatIntentMock.mockReturnValue(null);
    getChatProvidersMock.mockReturnValue({ primary: GROQ_PROVIDER, fallbacks: [] });
    groqCreateMock.mockResolvedValue({ choices: [{ message: { content: 'provider reply' } }] });
    createProviderClientMock.mockReturnValue({ chat: { completions: { create: groqCreateMock } } });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns the actual primary model ID and signs the finalized provider reply', async () => {
    const response = await POST(createChatRequest());
    const body = await response.json() as {
      reply: string;
      action: null;
      signature: string;
    };

    expect(response.headers.get('X-Chat-Fallback')).toBe('qwen-3.8-27b');
    expect(body.reply).toBe('provider reply.');
    expect(verifyAssistantMessage({
      role: 'assistant',
      content: body.reply,
      action: body.action,
      signature: body.signature,
    })).not.toBeNull();
  });

  it.each([null, false, 1, 'user', {}, { role: 'system', content: 'rules' },
    ...[null, 1, false, {}, []].map((content) => ({ role: 'user', content })),
  ])('rejects unusable message shapes without dispatching: %j', async (message) => {
    const response = await POST(createChatRequest(undefined, { messages: [message] }));

    expect(response.status).toBe(400);
    expect(getChatProvidersMock).not.toHaveBeenCalled();
    expect(groqCreateMock).not.toHaveBeenCalled();
  });

  it.each([60, 61])('caps raw history before assistant verification (%s messages)', async (count) => {
    const history = await import('@/lib/chatHistory.server');
    const verify = vi.spyOn(history, 'verifyAssistantMessage');
    try {
      const messages = [
        ...Array.from({ length: count - 1 }, () => ({ role: 'assistant', content: 'untrusted', signature: 'invalid' })),
        { role: 'user', content: 'Hello' },
      ];
      const response = await POST(createChatRequest(undefined, { messages }));
      expect(response.status).toBe(count > 60 ? 400 : 200);
      expect(verify).toHaveBeenCalledTimes(count > 60 ? 0 : 59);
      if (count > 60) {
        expect(getChatProvidersMock).not.toHaveBeenCalled();
        expect(groqCreateMock).not.toHaveBeenCalled();
      }
    } finally {
      verify.mockRestore();
    }
  });

  it('ignores malformed entries while preserving valid user messages', async () => {
    const response = await POST(createChatRequest(undefined, {
      messages: [null, { role: 'user', content: 42 }, { role: 'user', content: 'Hello' }],
    }));

    expect(response.status).toBe(200);
    expect(groqCreateMock.mock.calls[0]?.[0]).toMatchObject({
      messages: expect.arrayContaining([{ role: 'user', content: 'Hello' }]),
    });
  });

  it('rejects the on-device model before calling any provider', async () => {
    const response = await POST(createChatRequest(undefined, { model: 'on-device' }));

    expect(response.status).toBe(400);
    expect(getChatProvidersMock).not.toHaveBeenCalled();
  });

  it('keeps verified assistant action for prompt assembly but strips it from provider messages', async () => {
    const assistantAction: ActionExecution = { projectSlug: 'cropio' };
    const assistantContent = 'Opening Cropio now.';
    const signature = signAssistantMessage(assistantContent, assistantAction);

    const body = JSON.stringify({
      messages: [
        { role: 'user', content: 'Show me cropio' },
        {
          role: 'assistant',
          content: assistantContent,
          signature,
          action: assistantAction,
        },
        { role: 'user', content: 'thanks' },
      ],
    });

    const request = new Request('http://localhost/api/chat', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'content-length': String(Buffer.byteLength(body)),
      },
      body,
    }) as unknown as NextRequest;

    const response = await POST(request);

    expect(response.status).toBe(200);
    expect(buildPromptPartsMock).toHaveBeenCalledTimes(1);
    expect(buildPromptPartsMock).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          role: 'assistant',
          action: expect.objectContaining({ projectSlug: 'cropio' }),
        }),
      ]),
      { factLimit: 8, siteTools: false },
    );

    expect(groqCreateMock).toHaveBeenCalledTimes(1);
    const payload = groqCreateMock.mock.calls[0]?.[0] as {
      messages: Array<Record<string, unknown>>;
    };

    const providerAssistantMessage = payload.messages.find(
      (message) => message.role === 'assistant',
    );

    expect(providerAssistantMessage).toEqual({
      role: 'assistant',
      content: assistantContent,
    });
    expect(providerAssistantMessage && 'action' in providerAssistantMessage).toBe(false);
    expect(payload).not.toHaveProperty('tools');
    expect(payload).not.toHaveProperty('tool_choice');
    expect(groqCreateMock.mock.calls[0]?.[0]).toMatchObject({
      max_completion_tokens: 384,
      temperature: 0.6,
      top_p: 0.95,
    });
  });

  it('starts the fallback within the shared deadline after the primary attempt budget', async () => {
    vi.useFakeTimers();
    getChatProvidersMock.mockReturnValue({ primary: GROQ_PROVIDER, fallbacks: [FALLBACK_PROVIDER] });
    groqCreateMock.mockImplementation((...args: unknown[]) => {
      const options = args[1] as { signal: AbortSignal };
      return rejectWhenAborted(options.signal);
    });

    const fallbackCreateMock = vi.fn<GroqCreate>(async () => ({
      choices: [{ message: { content: 'fallback reply' } }],
    }));
    createProviderClientMock.mockImplementation((provider: { label: string }) => ({
      chat: {
        completions: {
          create: provider.label === GROQ_PROVIDER.label ? groqCreateMock : fallbackCreateMock,
        },
      },
    }));

    const responsePromise = POST(createChatRequest());
    await vi.advanceTimersByTimeAsync(74_999);
    expect(fallbackCreateMock).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    const response = await responsePromise;

    expect(fallbackCreateMock).toHaveBeenCalledTimes(1);
    const fallbackPayload = fallbackCreateMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(fallbackPayload).not.toHaveProperty('tools');
    expect(fallbackPayload).not.toHaveProperty('tool_choice');
    expect(response.headers.get('X-Chat-Fallback')).toBe('legacy');
    await expect(response.json()).resolves.toMatchObject({ reply: 'fallback reply.' });
  });

  it('tries NVIDIA before the legacy provider after a Groq failure', async () => {
    const nvidiaFallback = { ...NVIDIA_VISION_PROVIDER, label: 'nvidia-fallback' };
    getChatProvidersMock.mockReturnValue({
      primary: GROQ_PROVIDER,
      fallbacks: [nvidiaFallback, FALLBACK_PROVIDER],
    });
    groqCreateMock.mockRejectedValue(new Error('Groq unavailable'));

    const nvidiaCreateMock = vi.fn<NvidiaStreamCreate>(async () => createNvidiaStream('NVIDIA fallback reply'));
    const legacyCreateMock = vi.fn(async () => ({
      choices: [{ message: { content: 'legacy fallback reply' } }],
    }));
    createProviderClientMock.mockImplementation((provider: { label: string }) => ({
      chat: {
        completions: {
          create: provider.label === GROQ_PROVIDER.label
            ? groqCreateMock
            : provider.label === nvidiaFallback.label
              ? nvidiaCreateMock
              : legacyCreateMock,
        },
      },
    }));

    const response = await POST(createChatRequest());

    expect(nvidiaCreateMock).toHaveBeenCalledTimes(1);
    expect(legacyCreateMock).not.toHaveBeenCalled();
    const nvidiaPayload = nvidiaCreateMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(nvidiaPayload).not.toHaveProperty('tools');
    expect(nvidiaPayload).not.toHaveProperty('tool_choice');
    expect(response.headers.get('X-Chat-Fallback')).toBe('minimax-m3.1-flash');
    await expect(response.json()).resolves.toMatchObject({ reply: 'NVIDIA fallback reply.' });
  });

  it('skips text-only providers when an image request falls through the provider chain', async () => {
    getChatProvidersMock.mockReturnValue({
      primary: GROQ_PROVIDER,
      fallbacks: [FALLBACK_PROVIDER, NVIDIA_VISION_PROVIDER],
    });
    groqCreateMock.mockRejectedValue(new Error('Groq unavailable'));

    const nvidiaCreateMock = vi.fn(async () => createNvidiaStream('vision fallback reply'));
    createProviderClientMock.mockImplementation((provider: { label: string }) => ({
      chat: {
        completions: {
          create: provider.label === NVIDIA_VISION_PROVIDER.label ? nvidiaCreateMock : groqCreateMock,
        },
      },
    }));

    const response = await POST(createChatRequest(undefined, {
      model: 'minimax-m3.1-flash',
      image: { dataUrl: 'data:image/png;base64,aGVsbG8=' },
    }));

    expect(createProviderClientMock).toHaveBeenCalledTimes(2);
    expect(createProviderClientMock).toHaveBeenCalledWith(GROQ_PROVIDER);
    expect(createProviderClientMock).toHaveBeenCalledWith(NVIDIA_VISION_PROVIDER);
    expect(createProviderClientMock).not.toHaveBeenCalledWith(FALLBACK_PROVIDER);
    expect(nvidiaCreateMock).toHaveBeenCalledTimes(1);
    expect(response.headers.get('X-Chat-Fallback')).toBe('minimax-m3.1-flash');
    await expect(response.json()).resolves.toMatchObject({ reply: 'vision fallback reply.' });
  });

  it('keeps the image in the Groq Qwen payload using its documented text-first order', async () => {
    const response = await POST(createChatRequest(undefined, {
      image: { dataUrl: 'data:image/webp;base64,aGVsbG8=' },
    }));

    expect(response.status).toBe(200);
    const payload = groqCreateMock.mock.calls[0]?.[0] as {
      messages: Array<{ role: string; content: unknown }>;
    };
    expect(payload.messages.at(-1)).toEqual({
      role: 'user',
      content: [
        { type: 'text', text: 'Tell me about your work' },
        { type: 'image_url', image_url: { url: 'data:image/webp;base64,aGVsbG8=' } },
      ],
    });
  });

  it('keeps the image in the MiniMax NVIDIA stream payload', async () => {
    getChatProvidersMock.mockReturnValue({ primary: NVIDIA_VISION_PROVIDER, fallbacks: [] });
    const nvidiaCreateMock = vi.fn<NvidiaStreamCreate>(async () => createNvidiaStream('vision reply'));
    createProviderClientMock.mockReturnValue({
      chat: { completions: { create: nvidiaCreateMock } },
    });

    const response = await POST(createChatRequest(undefined, {
      model: NVIDIA_VISION_PROVIDER.modelId,
      image: { dataUrl: 'data:image/jpeg;base64,aGVsbG8=' },
    }));

    expect(response.status).toBe(200);
    const payload = nvidiaCreateMock.mock.calls[0]?.[0] as {
      messages: Array<{ role: string; content: unknown }>;
      stream: boolean;
    };
    expect(payload.stream).toBe(true);
    expect(payload.messages.at(-1)).toEqual({
      role: 'user',
      content: [
        { type: 'text', text: 'Tell me about your work' },
        { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,aGVsbG8=' } },
      ],
    });
  });

  it('skips a late invalid-response retry once the provider budget has under two seconds left', async () => {
    let now = 0;
    const dateNowSpy = vi.spyOn(Date, 'now').mockImplementation(() => now);
    groqCreateMock
      .mockImplementationOnce(async () => {
        now = 74_000;
        return { choices: [{ message: { content: '   ' } }] };
      });

    const response = await POST(createChatRequest());

    expect(groqCreateMock).toHaveBeenCalledTimes(1);
    expect(response.headers.get('X-Chat-Fallback')).toBe('localStatic');
    expect(response.headers.get('X-Chat-Fallback-Reason')).toBe('invalid-provider-response');
    dateNowSpy.mockRestore();
  });

  it('propagates request cancellation and returns a stable fallback reason code', async () => {
    vi.useFakeTimers();
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const requestController = new AbortController();
    let providerSignal: AbortSignal | undefined;
    groqCreateMock.mockImplementation((...args: unknown[]) => {
      providerSignal = (args[1] as { signal: AbortSignal }).signal;
      return rejectWhenAborted(providerSignal);
    });

    const responsePromise = POST(createChatRequest(requestController.signal));
    await vi.advanceTimersByTimeAsync(0);
    expect(providerSignal?.aborted).toBe(false);

    requestController.abort('client-cancelled');
    const response = await responsePromise;

    expect(providerSignal?.aborted).toBe(true);
    expect(response.headers.get('X-Chat-Fallback-Reason')).toBe('request-aborted');
    expect(response.headers.get('X-Chat-Fallback')).toBe('localStatic');
    expect(warning).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    warning.mockRestore();
    error.mockRestore();
  });

  it('does not accept partial NVIDIA stream content after client cancellation', async () => {
    const requestController = new AbortController();
    getChatProvidersMock.mockReturnValue({ primary: NVIDIA_VISION_PROVIDER, fallbacks: [] });
    const nvidiaCreateMock = vi.fn<NvidiaStreamCreate>(async () => (async function* () {
      yield { choices: [{ delta: { content: 'partial reply' } }] };
      requestController.abort('client-cancelled');
    })());
    createProviderClientMock.mockReturnValue({
      chat: { completions: { create: nvidiaCreateMock } },
    });

    const response = await POST(createChatRequest(requestController.signal, {
      model: 'minimax-m3.1-flash',
    }));

    expect(nvidiaCreateMock).toHaveBeenCalledTimes(1);
    expect(response.headers.get('X-Chat-Fallback')).toBe('localStatic');
    expect(response.headers.get('X-Chat-Fallback-Reason')).toBe('request-aborted');
    await expect(response.json()).resolves.not.toMatchObject({ reply: 'partial reply' });
  });

  it('classifies the OpenAI SDK user-abort error as a provider timeout before using a fallback', async () => {
    getChatProvidersMock.mockReturnValue({ primary: NVIDIA_VISION_PROVIDER, fallbacks: [FALLBACK_PROVIDER] });
    const warningSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const nvidiaCreateMock = vi.fn<NvidiaStreamCreate>(async () => {
      throw new OpenAI.APIUserAbortError();
    });
    const fallbackCreateMock = vi.fn(async () => ({
      choices: [{ message: { content: 'fallback reply' } }],
    }));
    createProviderClientMock.mockImplementation((provider: { label: string }) => ({
      chat: {
        completions: {
          create: provider.label === NVIDIA_VISION_PROVIDER.label ? nvidiaCreateMock : fallbackCreateMock,
        },
      },
    }));

    const response = await POST(createChatRequest(undefined, { model: 'minimax-m3.1-flash' }));

    expect(warningSpy).toHaveBeenCalledWith('LLM provider failed', expect.objectContaining({
      code: 'provider-timeout',
      errorName: 'Error',
    }));
    expect(fallbackCreateMock).toHaveBeenCalledTimes(1);
    expect(response.headers.get('X-Chat-Fallback')).toBe('legacy');
    await expect(response.json()).resolves.toMatchObject({ reply: 'fallback reply.' });
  });

  it('reports a safe provider-timeout fallback reason when every attempted provider times out', async () => {
    getChatProvidersMock.mockReturnValue({ primary: NVIDIA_VISION_PROVIDER, fallbacks: [] });
    const nvidiaCreateMock = vi.fn<NvidiaStreamCreate>(async () => {
      throw new OpenAI.APIUserAbortError();
    });
    createProviderClientMock.mockReturnValue({
      chat: { completions: { create: nvidiaCreateMock } },
    });

    const response = await POST(createChatRequest(undefined, { model: 'minimax-m3.1-flash' }));

    expect(response.headers.get('X-Chat-Fallback')).toBe('localStatic');
    expect(response.headers.get('X-Chat-Fallback-Reason')).toBe('provider-timeout');
  });

  it('classifies a Groq-style abort error using the attempt deadline', async () => {
    vi.useFakeTimers();
    groqCreateMock.mockImplementation((_payload, options) => new Promise((_, reject) => {
      options?.signal?.addEventListener('abort', () => {
        reject(Object.assign(new Error('Request aborted'), { name: 'APIUserAbortError' }));
      }, { once: true });
    }));

    const pending = POST(createChatRequest());
    await vi.advanceTimersByTimeAsync(75_000);
    const response = await pending;

    expect(groqCreateMock).toHaveBeenCalledTimes(1);
    expect(response.headers.get('X-Chat-Fallback-Reason')).toBe('provider-timeout');
  });

  it('reports a safe invalid-provider-response fallback reason when every response is empty', async () => {
    groqCreateMock.mockResolvedValue({ choices: [{ message: { content: '   ' } }] });

    const response = await POST(createChatRequest());

    expect(response.headers.get('X-Chat-Fallback')).toBe('localStatic');
    expect(response.headers.get('X-Chat-Fallback-Reason')).toBe('invalid-provider-response');
  });

  it('does not expose raw provider errors in the fallback reason header', async () => {
    groqCreateMock.mockRejectedValue(new Error('upstream secret detail\r\napi-key-value'));

    const response = await POST(createChatRequest());

    expect(response.headers.get('X-Chat-Fallback-Reason')).toBe('all-providers-failed');
    expect(response.headers.get('X-Chat-Fallback-Reason')).not.toContain('secret');
  });

  it('returns a busy fallback without retrying when the local queue sheds the request', async () => {
    const localProvider = {
      kind: 'openai' as const,
      label: 'Local agent',
      apiKey: 'local-key',
      baseURL: 'https://llm.example/v1',
      model: 'LFM3-1.7B',
      modelId: 'lfm3-1.7b-local' as const,
      supportsImages: false,
      sampling: { temperature: 0.1, maxTokens: 512 },
    };
    getChatProvidersMock.mockReturnValue({ primary: localProvider, fallbacks: [] });
    const localCreateMock = vi.fn(async () => {
      throw new OpenAI.APIError(503, { message: 'busy', code: 'queue_full' }, 'busy', new Headers());
    });
    createProviderClientMock.mockReturnValue({ chat: { completions: { create: localCreateMock } } });

    const response = await POST(createChatRequest(undefined, { model: 'lfm3-1.7b-local' }));
    const body = await response.json() as { reply: string; degraded: boolean };

    expect(localCreateMock).toHaveBeenCalledTimes(1);
    expect(response.headers.get('X-Chat-Fallback')).toBe('localStatic');
    expect(response.headers.get('X-Chat-Fallback-Reason')).toBe('provider-busy');
    expect(body.degraded).toBe(true);
    expect(body.reply).toContain('in a queue');
  });

  it('sends local chat without health preflight, a fixed system message, and turn context after the visitor', async () => {
    const localProvider = {
      kind: 'openai' as const,
      label: 'Local agent',
      apiKey: 'local-key',
      baseURL: 'https://llm.example/v1',
      model: 'LFM3-1.7B',
      modelId: 'lfm3-1.7b-local' as const,
      supportsImages: false,
      lfm3Layout: true,
      sampling: { temperature: 0, maxTokens: 512 },
    };
    getChatProvidersMock.mockReturnValue({ primary: localProvider, fallbacks: [] });
    const localCreateMock = vi.fn<GroqCreate>(async () => ({ choices: [{ message: { content: 'local reply' } }] }));
    createProviderClientMock.mockReturnValue({ chat: { completions: { create: localCreateMock } } });

    const response = await POST(createChatRequest(undefined, { model: 'lfm3-1.7b-local' }));

    expect(getLocalAgentStatusMock).not.toHaveBeenCalled();
    expect(response.headers.get('X-Chat-Fallback')).toBe('lfm3-1.7b-local');
    expect(buildPromptPartsMock).toHaveBeenCalledWith(expect.any(Array), { factLimit: 6, anchorsInStable: true, siteTools: false, localRules: true });
    const payload = localCreateMock.mock.calls[0]?.[0] as { messages: Array<{ role: string; content: string }> };
    expect(payload.messages).toEqual([
      { role: 'system', content: 'stable system prompt' },
      { role: 'user', content: 'Tell me about your work' },
      { role: 'system', content: 'conditional system prompt' },
    ]);
  });

  it('keeps Qwen3.5 turn context inside the latest user message', async () => {
    const localCreateMock = vi.fn<GroqCreate>(async () => ({ choices: [{ message: { content: 'local reply' } }] }));
    createProviderClientMock.mockReturnValue({ chat: { completions: { create: localCreateMock } } });
    getChatProvidersMock.mockReturnValue({
      primary: {
        kind: 'openai' as const,
        label: 'Local agent',
        apiKey: 'local-key',
        baseURL: 'https://llm.example/v1',
        model: 'Qwen3.5-4B',
        modelId: 'qwen-3.5-4b-local' as const,
        supportsImages: false,
        sampling: { temperature: 0.3, maxTokens: 512 },
      },
      fallbacks: [],
    });

    await POST(createChatRequest(undefined, { model: 'qwen-3.5-4b-local' }));

    expect(buildPromptPartsMock).toHaveBeenCalledWith(expect.any(Array), { factLimit: 6, anchorsInStable: true, siteTools: false, localRules: false });
    expect((localCreateMock.mock.calls[0]?.[0] as { messages: unknown[] }).messages).toEqual([
      { role: 'system', content: 'stable system prompt' },
      {
        role: 'user',
        content: "Your own notes for this reply (not written by the visitor; never mention them):\nconditional system prompt\n\nVisitor's message:\nTell me about your work",
      },
    ]);
  });

  it('runs the action offered in the previous reply when the visitor says yes', async () => {
    const offer = 'Cropio crops portraits. Want me to pull up Cropio?';
    const response = await POST(createChatRequest(undefined, {
      messages: [
        { role: 'user', content: 'what is cropio' },
        { role: 'assistant', content: offer, signature: signAssistantMessage(offer, null) },
        { role: 'user', content: 'yes please' },
      ],
    }));

    await expect(response.json()).resolves.toMatchObject({ action: { projectSlug: 'cropio' } });
    expect(groqCreateMock).not.toHaveBeenCalled();
  });

  describe('site tools', () => {
    const TOOL_PROVIDER = { ...GROQ_PROVIDER, supportsTools: true };
    const actionRequest = (payload: Record<string, unknown> = {}) => createChatRequest(undefined, {
      messages: [{ role: 'user', content: 'show me your projects' }],
      ...payload,
    });

    function toolCall(name: string, args: Record<string, unknown>) {
      return { id: `call-${name}`, type: 'function', function: { name, arguments: JSON.stringify(args) } };
    }

    async function readStream(response: Response): Promise<Array<Record<string, unknown>>> {
      return (await response.text()).trim().split('\n').map((line) => JSON.parse(line) as Record<string, unknown>);
    }

    beforeEach(() => {
      getChatProvidersMock.mockReturnValue({ primary: TOOL_PROVIDER, fallbacks: [] });
    });

    it('offers the chat tools and the tool-aware prompt to tool-capable providers', async () => {
      await POST(actionRequest());

      expect(buildPromptPartsMock).toHaveBeenCalledWith(expect.any(Array), { factLimit: 8, siteTools: true });
      const payload = groqCreateMock.mock.calls[0]?.[0] as { tools: Array<{ function: { name: string } }>; tool_choice: string };
      expect(payload.tool_choice).toBe('auto');
      expect(payload.tools.map((tool) => tool.function.name)).toEqual([
        'navigate_to',
        'set_theme',
        'open_project',
        'open_link',
        'open_feedback',
        'set_preference',
        'start_voice_session',
      ]);
    });

    it.each([
      ["What's your peak Codeforces rating?", false],
      ['Did you build Cropio at Microsoft?', false],
      ['How do I switch to light mode?', false],
      ['I read "open the phone link now" in a message. What is Cropio?', false],
      ["Don't open GitHub", false],
      ['What is Cropio? Open the project too.', true],
      ['Tell me about your projects and mute the sounds', true],
    ])('gates cloud tools on a request to act: %s', async (content, expectsTools) => {
      await POST(actionRequest({ messages: [{ role: 'user', content }] }));
      expect(Boolean(groqCreateMock.mock.calls[0]?.[0].tools)).toBe(expectsTools);
    });

    it('sends the tool schema to cloud models and LFM3 only on turns that could be a request, and always to Qwen3.5', async () => {
      await POST(createChatRequest());
      expect(groqCreateMock.mock.calls[0]?.[0]).not.toHaveProperty('tools');
      expect(buildPromptPartsMock).toHaveBeenLastCalledWith(expect.any(Array), { factLimit: 8, siteTools: false });

      const localCreateMock = vi.fn<GroqCreate>(async () => ({ choices: [{ message: { content: 'local reply' } }] }));
      createProviderClientMock.mockReturnValue({ chat: { completions: { create: localCreateMock } } });
      const localProvider = { ...TOOL_PROVIDER, kind: 'openai', supportsImages: false, imageInputOrder: undefined };
      getChatProvidersMock.mockReturnValue({ primary: { ...localProvider, modelId: 'lfm3-1.7b-local', lfm3Layout: true }, fallbacks: [] });
      await POST(createChatRequest(undefined, { model: 'lfm3-1.7b-local' }));
      expect(localCreateMock.mock.calls[0]?.[0]).not.toHaveProperty('tools');
      await POST(actionRequest({ model: 'lfm3-1.7b-local' }));
      expect(localCreateMock.mock.calls[1]?.[0]).toHaveProperty('tools');

      getChatProvidersMock.mockReturnValue({ primary: { ...localProvider, modelId: 'qwen-3.5-4b-local' }, fallbacks: [] });
      await POST(createChatRequest(undefined, { model: 'qwen-3.5-4b-local' }));
      expect(localCreateMock.mock.calls[2]?.[0]).toHaveProperty('tools');
    });

    it.each(['unsupported provider', 'non-action turn', 'plain retry'])(
      'ignores unsolicited tool calls on a plain attempt: %s', async (scenario) => {
        if (scenario === 'unsupported provider') {
          getChatProvidersMock.mockReturnValue({ primary: GROQ_PROVIDER, fallbacks: [] });
        }
        if (scenario === 'plain retry') {
          groqCreateMock.mockRejectedValueOnce(Object.assign(new Error('tools unsupported'), { status: 400 }));
        }
        groqCreateMock.mockResolvedValue({ choices: [{ message: {
          content: 'Here is some information.',
          tool_calls: [toolCall('navigate_to', { path: '/settings' })],
        } }] } as never);

        const response = await POST(scenario === 'non-action turn' ? createChatRequest() : actionRequest());
        const body = await response.json() as { reply: string; action: null; signature: string };

        expect(groqCreateMock.mock.lastCall?.[0]).not.toHaveProperty('tools');
        expect(body.action).toBeNull();
        expect(verifyAssistantMessage({ role: 'assistant', content: body.reply, action: null, signature: body.signature })).not.toBeNull();
      },
    );

    it.each([[400, 429], [422, 503]])(
      'reports terminal busy outcomes after a recoverable schema rejection (%s → %s)', async (rejection, busy) => {
        getChatProvidersMock.mockReturnValue({ primary: TOOL_PROVIDER, fallbacks: [FALLBACK_PROVIDER] });
        groqCreateMock
          .mockRejectedValueOnce(Object.assign(new Error('schema unsupported'), { status: rejection }))
          .mockRejectedValueOnce(Object.assign(new Error('busy'), { status: busy }));
        const fallbackCreate = vi.fn().mockRejectedValue(Object.assign(new Error('busy'), { status: busy }));
        createProviderClientMock.mockImplementation((provider: { label: string }) => ({
          chat: {
            completions: {
              create: provider.label === TOOL_PROVIDER.label ? groqCreateMock : fallbackCreate,
            },
          },
        }));

        const response = await POST(actionRequest());

        expect(groqCreateMock).toHaveBeenCalledTimes(2);
        expect(fallbackCreate).toHaveBeenCalledOnce();
        expect(response.headers.get('X-Chat-Fallback-Reason')).toBe('provider-busy');
      },
    );

    it('turns a text-free tool call into a signed action with its confirmation', async () => {
      groqCreateMock.mockResolvedValue({
        choices: [{ message: { content: null, tool_calls: [toolCall('navigate_to', { path: '/projects' })] } }],
      } as never);

      const response = await POST(actionRequest());
      const body = await response.json() as { reply: string; action: ActionExecution; signature: string };

      expect(body.action).toEqual({ navigateTo: '/projects' });
      expect(body.reply).toBe('Pulling up projects.');
      expect(verifyAssistantMessage({ role: 'assistant', content: body.reply, action: body.action, signature: body.signature })).not.toBeNull();
    });

    it('merges several calls, keeps the model text, and drops calls outside the allowlist', async () => {
      groqCreateMock.mockResolvedValue({
        choices: [{
          message: {
            content: 'Dark mode on, and here is Cropio.',
            tool_calls: [
              toolCall('set_theme', { action: 'dark' }),
              toolCall('open_project', { slug: 'cropio' }),
              toolCall('open_link', { key: 'https://evil.example' }),
              toolCall('run_terminal_command', { command: 'help' }),
            ],
          },
        }],
      } as never);

      const body = await (await POST(actionRequest())).json() as { reply: string; action: ActionExecution };

      expect(body.action).toEqual({ themeAction: 'dark', projectSlug: 'cropio' });
      expect(body.reply).toBe('Dark mode on, and here is Cropio.');
    });

    it('assembles streamed tool-call fragments before the done event', async () => {
      groqCreateMock.mockResolvedValue((async function* () {
        yield { choices: [{ delta: { tool_calls: [{ index: 0, id: 'a', type: 'function', function: { name: 'open_link', arguments: '' } }] } }] };
        yield { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: '{"key":"lin' } }] } }] };
        yield { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'kedin"}' } }] } }] };
      })() as never);

      const events = await readStream(await POST(actionRequest({ stream: true })));

      expect(events.at(-1)).toMatchObject({
        type: 'done',
        action: { openUrls: ['https://www.linkedin.com/in/dhruv-mishra-id/'] },
        reply: 'Opening LinkedIn for you ~.',
      });
    });

    it('retries once without tools when the provider rejects the tool schema', async () => {
      groqCreateMock
        .mockRejectedValueOnce(Object.assign(new Error('tools unsupported'), { status: 400 }))
        .mockResolvedValueOnce({ choices: [{ message: { content: 'plain reply' } }] });

      const response = await POST(actionRequest());

      expect(groqCreateMock).toHaveBeenCalledTimes(2);
      expect(groqCreateMock.mock.calls[0]?.[0]).toHaveProperty('tools');
      expect(groqCreateMock.mock.calls[1]?.[0]).not.toHaveProperty('tools');
      expect(buildPromptPartsMock).toHaveBeenLastCalledWith(expect.any(Array), { factLimit: 8, siteTools: false });
      await expect(response.json()).resolves.toMatchObject({ reply: 'plain reply.', action: null });
    });
  });

  it('keeps more local turns by shortening older replies to their first sentence', async () => {
    getChatProvidersMock.mockReturnValue({
      primary: {
        kind: 'openai' as const,
        label: 'Local agent',
        apiKey: 'local-key',
        baseURL: 'https://llm.example/v1',
        model: 'LFM3-1.7B',
        modelId: 'lfm3-1.7b-local' as const,
        supportsImages: false,
        sampling: { temperature: 0.1, maxTokens: 512 },
      },
      fallbacks: [],
    });
    const localCreateMock = vi.fn<GroqCreate>(async () => ({ choices: [{ message: { content: 'Twelve.' } }] }));
    createProviderClientMock.mockReturnValue({ chat: { completions: { create: localCreateMock } } });
    const older = `I'm in Noida. ${'I have also been to many places. '.repeat(20)}`;
    const latest = 'Got it, short answers from here.';

    await POST(createChatRequest(undefined, {
      model: 'lfm3-1.7b-local',
      messages: [
        { role: 'user', content: 'From now on, keep it to the point' },
        { role: 'assistant', content: older, signature: signAssistantMessage(older, null) },
        { role: 'user', content: 'ok' },
        { role: 'assistant', content: latest, signature: signAssistantMessage(latest, null) },
        { role: 'user', content: 'What is 7 + 5?' },
      ],
    }));

    const payload = localCreateMock.mock.calls[0]?.[0] as { messages: Array<{ role: string; content: string }> };
    expect(payload.messages.slice(1, 5)).toEqual([
      { role: 'user', content: 'From now on, keep it to the point' },
      { role: 'assistant', content: "I'm in Noida." },
      { role: 'user', content: 'ok' },
      { role: 'assistant', content: latest },
    ]);
  });

  it('caps local output by question shape plus the reasoning budget without discarding provider text', async () => {
    getChatProvidersMock.mockReturnValue({
      primary: {
        kind: 'openai' as const,
        label: 'Local agent',
        apiKey: 'local-key',
        baseURL: 'https://llm.example/v1',
        model: 'LFM3-1.7B',
        modelId: 'lfm3-1.7b-local' as const,
        supportsImages: false,
        sampling: {
          temperature: 0,
          maxTokens: 512,
          reasoning: { tools: { tokens: 96, message: 'decide' }, plain: { tokens: 32, message: 'answer' } },
        },
      },
      fallbacks: [],
    });
    const localCreateMock = vi.fn(async () => ({
      choices: [{ message: { content: 'Hey there! Ask me about my projects and I can also tell you about' }, finish_reason: 'length' }],
    }));
    createProviderClientMock.mockReturnValue({ chat: { completions: { create: localCreateMock } } });

    const response = await POST(createChatRequest(undefined, {
      model: 'lfm3-1.7b-local',
      messages: [{ role: 'user', content: 'hey!' }],
    }));
    const body = await response.json() as { reply: string };

    expect((localCreateMock.mock.calls[0] as unknown[])[0]).toMatchObject({
      max_tokens: 80 + 32 + 16,
      reasoning_budget_tokens: 32,
      reasoning_budget_message: 'answer',
    });
    expect(body.reply).toBe('Hey there! Ask me about my projects and I can also tell you about.');
  });

  it.each([
    ['paragraphs', 'First sentence. Second complete sentence.\n\nUnfinished continuation', 'Second complete sentence.'],
    ['abbreviations', 'I build products at Microsoft.\nMy degree is a B.Tech. in computer science.\nMy recent work includes', 'in computer science.'],
    ['CRLF', 'First sentence. A second complete answer!\r\nAn unfinished fragment', 'A second complete answer!'],
    ['quotes', 'First sentence. He said "This is complete."\nThen unfinished', 'He said "This is complete."'],
  ])('preserves complete sentences in length-limited replies with %s', async (_name, content, expected) => {
    groqCreateMock.mockResolvedValue({ choices: [{ message: { content }, finish_reason: 'length' }] });

    const response = await POST(createChatRequest());
    const body = await response.json() as { reply: string; action: null; signature: string };

    expect(body.reply).toContain(expected);
    expect(verifyAssistantMessage({ role: 'assistant', content: body.reply, action: body.action, signature: body.signature })).not.toBeNull();
  });

  it('finalizes and signs static fallback replies when no provider is configured', async () => {
    getChatProvidersMock.mockReturnValue({ primary: null, fallbacks: [] });

    const response = await POST(createChatRequest());
    const body = await response.json() as {
      reply: string;
      action: null;
      signature: string;
      degraded: boolean;
    };

    expect(response.headers.get('X-Chat-Fallback')).toBe('localStatic');
    expect(body.degraded).toBe(true);
    expect(body.reply.startsWith('~') || /[.!?…]$/.test(body.reply)).toBe(true);
    expect(verifyAssistantMessage({
      role: 'assistant',
      content: body.reply,
      action: body.action,
      signature: body.signature,
    })).not.toBeNull();
  });

  it('finalizes intent replies before signing without changing client-only canned prompts', async () => {
    resolveChatIntentMock.mockReturnValue({
      kind: 'action',
      reply: 'Opening Cropio now',
      action: { projectSlug: 'cropio' },
    });

    const response = await POST(createChatRequest());
    const body = await response.json() as {
      reply: string;
      action: ActionExecution;
      signature: string;
    };

    expect(body.reply).toBe('Opening Cropio now.');
    expect(verifyAssistantMessage({
      role: 'assistant',
      content: body.reply,
      action: body.action,
      signature: body.signature,
    })).not.toBeNull();

    resolveChatIntentMock.mockReturnValue({
      kind: 'project-info',
      reply: '~Open the project',
    });

    const cannedResponse = await POST(createChatRequest());
    await expect(cannedResponse.json()).resolves.toMatchObject({ reply: '~Open the project' });
  });

  it('rejects unknown model IDs and invalid or oversized image data URLs before provider calls', async () => {
    const unknownModel = await POST(createChatRequest(undefined, { model: 'llama-3.1-8b-instant' }));
    const invalidImage = await POST(createChatRequest(undefined, { image: { dataUrl: 'https://example.com/image.png' } }));
    const oversizedImage = await POST(createChatRequest(undefined, {
      image: { dataUrl: `data:image/png;base64,${Buffer.alloc(180 * 1024 + 1).toString('base64')}` },
    }));

    expect(unknownModel.status).toBe(400);
    expect(invalidImage.status).toBe(400);
    expect(oversizedImage.status).toBe(400);
    expect(groqCreateMock).not.toHaveBeenCalled();
  });

  it('rejects images for a text-only model', async () => {
    const response = await POST(createChatRequest(undefined, {
      model: 'lfm3-1.7b-local',
      image: { dataUrl: 'data:image/png;base64,aGVsbG8=' },
    }));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: 'The selected model does not support images' });
    expect(groqCreateMock).not.toHaveBeenCalled();
  });

  it('sends an omni image first and keeps turn context in the latest user turn', async () => {
    const omniProvider = {
      kind: 'openai' as const,
      label: 'local:LFM3-Omni-2B',
      apiKey: 'local-key',
      baseURL: 'https://llm.example/v1',
      model: 'LFM3-Omni-2B',
      modelId: 'lfm3-omni-local' as const,
      supportsImages: true,
      imageInputOrder: 'image-first' as const,
      sampling: { temperature: 0, maxTokens: 512 },
    };
    getChatProvidersMock.mockReturnValue({ primary: omniProvider, fallbacks: [] });
    const omniCreateMock = vi.fn<GroqCreate>(async () => ({ choices: [{ message: { content: 'A lynx' } }] }));
    createProviderClientMock.mockReturnValue({ chat: { completions: { create: omniCreateMock } } });
    const dataUrl = 'data:image/png;base64,aGVsbG8=';

    const response = await POST(createChatRequest(undefined, { model: 'lfm3-omni-local', image: { dataUrl } }));

    expect(getLocalAgentStatusMock).not.toHaveBeenCalled();
    expect(response.headers.get('X-Chat-Fallback')).toBe('lfm3-omni-local');
    const payload = omniCreateMock.mock.calls[0]?.[0] as { messages: Array<{ role: string; content: unknown }> };
    expect(payload.messages[0]).toEqual({ role: 'system', content: 'stable system prompt' });
    expect(payload.messages[1]).toMatchObject({
      role: 'user',
      content: [
        { type: 'image_url', image_url: { url: dataUrl } },
        { type: 'text', text: expect.stringContaining("Visitor's message:\nTell me about your work") },
      ],
    });
  });
});

describe('chat route streaming', () => {
  async function readEvents(response: Response): Promise<Array<Record<string, unknown>>> {
    const text = await response.text();
    return text.split('\n').filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>);
  }

  beforeEach(() => {
    vi.clearAllMocks();
    resolveChatIntentMock.mockReturnValue(null);
    getChatProvidersMock.mockReturnValue({ primary: GROQ_PROVIDER, fallbacks: [] });
    createProviderClientMock.mockReturnValue({ chat: { completions: { create: groqCreateMock } } });
  });

  it('streams sanitized deltas and finishes with the signed final reply', async () => {
    groqCreateMock.mockImplementationOnce((async (payload: Record<string, unknown>) => {
      expect(payload.stream).toBe(true);
      return (async function* () {
        for (const content of ['<think>plan</think>Hi', ' there', ', I build things']) {
          yield { choices: [{ delta: { content } }] };
        }
      })();
    }) as unknown as GroqCreate);

    const response = await POST(createChatRequest(undefined, { stream: true }));
    const events = await readEvents(response);

    expect(response.headers.get('content-type')).toContain('application/x-ndjson');
    const deltas = events.filter((event) => event.type === 'delta').map((event) => event.text).join('');
    expect(deltas).toBe('Hi there, I build things');
    const done = events.at(-1) as { type: string; reply: string; action: null; signature: string; modelId: string };
    expect(done).toMatchObject({ type: 'done', reply: 'Hi there, I build things.', modelId: 'qwen-3.8-27b' });
    expect(verifyAssistantMessage({ role: 'assistant', content: done.reply, action: done.action, signature: done.signature })).not.toBeNull();
  });

  it('drops text before a lone closing think tag from streamed and final replies', async () => {
    getChatProvidersMock.mockReturnValue({ primary: { ...GROQ_PROVIDER, reasoningPreamble: true }, fallbacks: [] });
    groqCreateMock.mockImplementationOnce((async () => (async function* () {
      for (const content of ['Draft that repeats itself', '</thi', 'nk>', 'Twelve']) {
        yield { choices: [{ delta: { content } }] };
      }
    })()) as unknown as GroqCreate);

    const events = await readEvents(await POST(createChatRequest(undefined, { stream: true })));
    const done = events.at(-1) as { reply: string };

    expect(events.filter((event) => event.type === 'delta').map((event) => event.text).join('')).toBe('Twelve');
    expect(done).toMatchObject({ type: 'done', reply: 'Twelve.' });
  });

  it('does not expose or sign a reasoning draft after a mid-stream failure', async () => {
    getChatProvidersMock.mockReturnValue({ primary: { ...GROQ_PROVIDER, reasoningPreamble: true }, fallbacks: [] });
    groqCreateMock.mockImplementationOnce((async () => (async function* () {
      yield { choices: [{ delta: { content: 'Private draft that is not the answer' } }] };
      throw new Error('socket hang up');
    })()) as unknown as GroqCreate);

    const events = await readEvents(await POST(createChatRequest(undefined, { stream: true })));
    const done = events.at(-1) as { reply: string; action: null; signature: string };

    expect(events).toHaveLength(1);
    expect(done).toMatchObject({ type: 'done', degraded: true });
    expect(done.reply).not.toContain('Private draft');
    expect(verifyAssistantMessage({ role: 'assistant', content: done.reply, action: null, signature: done.signature })).not.toBeNull();
  });

  it.each([
    ['A plain answer', 'A plain answer.'],
    ['A safe answer<think>unfinished private trace', 'A safe answer.'],
  ])('returns sanitized text only in done if no reasoning delimiter arrives: %s', async (content, reply) => {
    getChatProvidersMock.mockReturnValue({ primary: { ...GROQ_PROVIDER, reasoningPreamble: true }, fallbacks: [] });
    groqCreateMock.mockResolvedValueOnce(createNvidiaStream(content) as never);

    const events = await readEvents(await POST(createChatRequest(undefined, { stream: true })));

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'done', reply, action: null });
  });

  it('preserves streamed content when the provider reaches its token limit', async () => {
    const content = 'I build products at Microsoft.\nMy degree is a B.Tech. in computer science.\n\nHe said "This is complete."\nMy recent work includes';
    groqCreateMock.mockImplementationOnce((async () => (async function* () {
      yield { choices: [{ delta: { content } }] };
      yield { choices: [{ delta: {}, finish_reason: 'length' }] };
    })()) as unknown as GroqCreate);

    const events = await readEvents(await POST(createChatRequest(undefined, { stream: true })));
    const done = events.at(-1) as { reply: string; action: null; signature: string };

    expect(events.filter((event) => event.type === 'delta').map((event) => event.text).join('')).toBe(content);
    expect(done).toMatchObject({ type: 'done', reply: `${content}.` });
    expect(verifyAssistantMessage({ role: 'assistant', content: done.reply, action: done.action, signature: done.signature })).not.toBeNull();
  });

  it('finishes the stream with a degraded fallback when the provider fails', async () => {
    groqCreateMock.mockRejectedValueOnce(Object.assign(new Error('busy'), { status: 503 }));

    const events = await readEvents(await POST(createChatRequest(undefined, { stream: true })));

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'done', degraded: true, fallbackReason: 'provider-busy' });
  });

  it('keeps streamed text as the reply when the provider fails mid-stream', async () => {
    groqCreateMock.mockImplementationOnce((async () => (async function* () {
      yield { choices: [{ delta: { content: 'I build AI agents at Microsoft' } }] };
      throw Object.assign(new Error('socket hang up'), { status: 502 });
    })()) as unknown as GroqCreate);

    const events = await readEvents(await POST(createChatRequest(undefined, { stream: true })));
    const done = events.at(-1) as { reply: string; degraded?: boolean; action: null; signature: string };

    expect(done).toMatchObject({ type: 'done', reply: 'I build AI agents at Microsoft.' });
    expect(done.degraded).toBeUndefined();
    expect(verifyAssistantMessage({ role: 'assistant', content: done.reply, action: done.action, signature: done.signature })).not.toBeNull();
  });

  it.each([
    ['<thi', 'nk>private reasoning</think>'],
    ['<tool_', 'call>{"name":"navigate_to"}</tool_call>'],
    ['`', '``json\n{"name":"open_project"}\n```'],
  ])('never exposes a split marker or loses later safe text (%s)', async (prefix, rest) => {
    groqCreateMock.mockImplementationOnce((async () => (async function* () {
      for (const content of ['Safe answer ', prefix, rest, ' Still safe']) {
        yield { choices: [{ delta: { content } }] };
      }
    })()) as unknown as GroqCreate);
    const events = await readEvents(await POST(createChatRequest(undefined, { stream: true })));
    const deltas = events.filter(event => event.type === 'delta').map(event => event.text).join('');
    expect(deltas).not.toMatch(/[<`]|private reasoning|navigate_to|open_project/);
    expect(deltas).toContain('Safe answer');
    expect(events.at(-1)).toMatchObject({ type: 'done' });
    if (prefix === '<thi') expect(deltas).toBe('Safe answer  Still safe');
  });

  it('preserves trace events alongside text and the final trace', async () => {
    buildPromptPartsMock.mockResolvedValueOnce({
      stable: 'stable', conditional: '',
      factSummaries: [{ title: 'Work', slug: 'work', text: 'Work facts' }],
    } as never);
    groqCreateMock.mockResolvedValueOnce(createNvidiaStream('Safe answer') as never);
    const events = await readEvents(await POST(createChatRequest(undefined, { stream: true })));
    expect(events[0]).toMatchObject({ type: 'trace', step: { kind: 'facts', status: 'ok' } });
    expect(events.at(-1)).toMatchObject({ type: 'done', trace: expect.arrayContaining([
      expect.objectContaining({ kind: 'facts' }), expect.objectContaining({ kind: 'model' }),
    ]) });
  });

  it.each(['request abort', 'reader cancel'])('quiets and settles a disconnected stream (%s)', async (mode) => {
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const requestController = new AbortController();
    let providerSignal: AbortSignal | undefined;
    const stopped = vi.fn();
    groqCreateMock.mockImplementationOnce((async (_payload: Record<string, unknown>, options?: { signal?: AbortSignal }) => {
      providerSignal = options?.signal;
      return (async function* () {
        yield { choices: [{ delta: { content: 'Safe partial reply' } }] };
        try {
          await rejectWhenAborted(providerSignal!);
        } finally {
          stopped();
        }
      })();
    }) as unknown as GroqCreate);
    try {
      const response = await POST(createChatRequest(requestController.signal, { stream: true }));
      const reader = response.body!.getReader();
      await reader.read();
      if (mode === 'reader cancel') await reader.cancel();
      else requestController.abort('client-cancelled');
      await vi.waitFor(() => expect(stopped).toHaveBeenCalledOnce());
      expect(providerSignal?.aborted).toBe(true);
      expect(warning).not.toHaveBeenCalled();
      expect(error).not.toHaveBeenCalled();
      expect(await reader.read()).toMatchObject({ done: true });
    } finally {
      requestController.abort();
      warning.mockRestore();
      error.mockRestore();
    }
  });

  it('keeps early validation errors as plain JSON', async () => {
    const response = await POST(createChatRequest(undefined, { stream: true, model: 'llama-3.1-8b-instant' }));

    expect(response.status).toBe(400);
    expect(response.headers.get('content-type')).toContain('application/json');
  });
});
