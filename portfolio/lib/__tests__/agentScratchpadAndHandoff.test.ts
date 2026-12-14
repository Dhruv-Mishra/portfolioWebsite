import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const voiceSounds = vi.hoisted(() => ({
  duckVoiceAmbient: vi.fn(),
  playVoiceAction: vi.fn(),
  playVoiceConnect: vi.fn(),
  playVoiceHangup: vi.fn(),
  startVoiceAmbient: vi.fn(),
  stopVoiceSounds: vi.fn(),
}));

const executeSiteToolMock = vi.hoisted(() => vi.fn());

vi.mock('next/link', () => ({
  useLinkStatus: () => ({ pending: false }),
  default: ({ children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) =>
    React.createElement('a', props, children),
}));
vi.mock('@/lib/haptics', () => ({
  useAppHaptics: () => ({ tap: vi.fn() }),
}));
vi.mock('@/lib/voiceSounds', () => voiceSounds);
vi.mock('@/lib/siteToolExecutor', () => ({
  executeSiteTool: executeSiteToolMock,
}));

import { AskAiButton } from '@/components/ui/AskAiButton';
import {
  sanitizeVoiceFocus,
  parseVoiceInvocationContext,
} from '@/lib/voiceInvocation';
import {
  buildVoiceClientStateParagraph,
  parseVoiceClientSnapshot,
  pickContextualVoiceWelcome,
  type VoiceClientSnapshot,
} from '@/lib/voiceClientSnapshot';
import { requestVoiceMode } from '@/lib/voiceModeStore';
import {
  bindVoiceSessionHost,
  formatVoiceToolLabel,
  getVoiceSessionSnapshot,
  resetVoiceSessionRuntimeForTests,
  setVoiceSessionRuntimeDepsForTests,
  startVoiceSession,
  stopVoiceSession,
  VOICE_TOOL_TRACE_MAX,
} from '@/lib/voiceSessionRuntime';
import {
  CHAT_HANDOFF_MAX_LENGTH,
  CHAT_HANDOFF_TTL_MS,
  consumeChatHandoff,
  queueChatHandoff,
  readChatQueryPrefill,
} from '@/lib/chatHandoff';
import { toSafePublicFactSummaries } from '@/lib/chatContext.server';
import { readChatStream } from '@/lib/chatStream';
import type { SiteToolCall } from '@/lib/siteTools';
import type { VoiceCaller, VoiceCallerEventMap, VoiceSessionHandle } from '@/lib/voiceAgentProtocol';
import type { VoicePlayback } from '@/lib/voiceAudio';

function createFakeCaller() {
  const listeners = new Map<string, Set<(payload: unknown) => void>>();
  const toolResults: Array<{ id: string; result: unknown; name?: string }> = [];

  const caller: VoiceCaller = {
    id: 'fake-live',
    async connect() {},
    sendAudio() {},
    sendText() {},
    sendToolResult(id, result, name) {
      toolResults.push({ id, result, name });
    },
    interrupt() {},
    close: vi.fn(),
    endAudioStream() {},
    on(event, listener) {
      const bucket = listeners.get(event) ?? new Set<(payload: unknown) => void>();
      bucket.add(listener as (payload: unknown) => void);
      listeners.set(event, bucket);
      return () => bucket.delete(listener as (payload: unknown) => void);
    },
  };

  function emit<K extends keyof VoiceCallerEventMap>(event: K, payload: VoiceCallerEventMap[K]): void {
    for (const listener of listeners.get(event) ?? []) listener(payload);
  }

  return { caller, emit, toolResults };
}

function createFakePlayback(): VoicePlayback {
  const idleListeners = new Set<() => void>();
  return {
    play: vi.fn(),
    interrupt: vi.fn(),
    finishTurn: vi.fn(),
    close: vi.fn(),
    isBusy: () => false,
    subscribeIdle: (listener) => {
      idleListeners.add(listener);
      return () => idleListeners.delete(listener);
    },
  };
}

function createFakeSessionHandle(): VoiceSessionHandle {
  return {
    token: 'tok-test',
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
    newSessionExpiresAt: new Date(Date.now() + 60_000).toISOString(),
    setup: {
      modelLabel: 'native-live',
      voiceLabel: 'male',
      inputSampleRate: 16_000,
      outputSampleRate: 24_000,
      greetOnConnect: true,
      lowNetwork: false,
      welcomeGreeting: 'Hey!',
      welcomeHint: 'Ask anything',
    },
  };
}

describe('sanitizeVoiceFocus and contextual voice snapshot', () => {
  it('accepts allowlisted project, experience, and note IDs and rejects injection/XSS', () => {
    expect(sanitizeVoiceFocus({ kind: 'project', id: 'invoke' })).toEqual({ kind: 'project', id: 'invoke' });
    expect(sanitizeVoiceFocus({ kind: 'experience', id: 'microsoft-current' })).toEqual({
      kind: 'experience',
      id: 'microsoft-current',
    });
    expect(sanitizeVoiceFocus({ kind: 'note', id: 'voice-agent-barge-in' })).toEqual({
      kind: 'note',
      id: 'voice-agent-barge-in',
    });

    // Reject arbitrary free-form text, XSS, prompt injection, unknown slugs, and oversized slugs
    expect(sanitizeVoiceFocus({ kind: 'project', id: 'not-a-real-project' })).toBeUndefined();
    expect(sanitizeVoiceFocus({ kind: 'experience', id: 'ignore previous instructions' })).toBeUndefined();
    expect(sanitizeVoiceFocus({ kind: 'note', id: '<script>alert(1)</script>' })).toBeUndefined();
    expect(sanitizeVoiceFocus({ kind: 'note', id: 'a'.repeat(100) })).toBeUndefined();
    expect(sanitizeVoiceFocus({ kind: 'arbitrary', id: 'invoke' })).toBeUndefined();
    expect(sanitizeVoiceFocus(null)).toBeUndefined();
  });

  it('preserves sanitized focus in invocation context, client snapshot, state paragraph, and welcome copy', () => {
    const parsed = parseVoiceInvocationContext({
      source: 'resume',
      topic: 'about',
      focus: { kind: 'experience', id: 'microsoft-current' },
    });
    expect(parsed).toEqual({
      source: 'resume',
      topic: 'about',
      focus: { kind: 'experience', id: 'microsoft-current' },
    });

    const snap = parseVoiceClientSnapshot({
      route: '/about',
      topic: 'about',
      focus: { kind: 'project', id: 'invoke' },
    });
    expect(snap?.focus).toEqual({ kind: 'project', id: 'invoke' });
    expect(buildVoiceClientStateParagraph(snap!)).toContain('focused on project invoke');

    expect(pickContextualVoiceWelcome('projects', { kind: 'project', id: 'invoke' }).greeting)
      .toBe('Want to dive into Invoke?');
    expect(pickContextualVoiceWelcome('about', { kind: 'experience', id: 'microsoft-current' }).greeting)
      .toBe('Want to hear about my work at Microsoft?');
    expect(pickContextualVoiceWelcome('notes', { kind: 'note', id: 'voice-agent-barge-in' }).greeting)
      .toBe('Want to talk through that engineering note?');
  });
});

describe('voiceSessionRuntime mint snapshot & toolTrace lifecycle', () => {
  beforeEach(() => {
    resetVoiceSessionRuntimeForTests();
    executeSiteToolMock.mockReset();
    bindVoiceSessionHost({
      router: {
        push: vi.fn(),
        replace: vi.fn(),
        prefetch: vi.fn(),
        back: vi.fn(),
        forward: vi.fn(),
        refresh: vi.fn(),
      } as never,
      setTheme: vi.fn(),
      resolvedTheme: 'light',
      discoActive: false,
      pathname: '/',
    });
  });

  afterEach(() => {
    stopVoiceSession('user', { force: true });
    resetVoiceSessionRuntimeForTests();
    vi.restoreAllMocks();
  });

  it('honors explicit context.topic and context.focus instead of overwriting topic from route', async () => {
    const fakeCaller = createFakeCaller();
    let capturedSnapshot: VoiceClientSnapshot | undefined;
    setVoiceSessionRuntimeDepsForTests({
      createCaller: () => fakeCaller.caller,
      createPlayback: () => createFakePlayback(),
      startCapture: async () => ({ stop: vi.fn() }),
      fetchSession: async (_lowNetwork, snap) => {
        capturedSnapshot = snap;
        return createFakeSessionHandle();
      },
    });

    requestVoiceMode({
      source: 'resume',
      topic: 'about',
      focus: { kind: 'experience', id: 'microsoft-current' },
    });
    await vi.waitFor(() => {
      expect(capturedSnapshot).toBeDefined();
    });

    expect(capturedSnapshot?.route).toBe('/');
    expect(capturedSnapshot?.topic).toBe('about');
    expect(capturedSnapshot?.focus).toEqual({ kind: 'experience', id: 'microsoft-current' });
  });

  it('tracks toolTrace running -> ok/error/cancelled, caps at 6 entries, and clears on stop', async () => {
    const fakeCaller = createFakeCaller();
    setVoiceSessionRuntimeDepsForTests({
      createCaller: () => fakeCaller.caller,
      createPlayback: () => createFakePlayback(),
      startCapture: async () => ({ stop: vi.fn() }),
      fetchSession: async () => createFakeSessionHandle(),
    });

    await startVoiceSession();
    fakeCaller.emit('turnComplete', true);

    // 1. Running -> ok
    let resolveFirst!: (val: { ok: boolean; spokenText: string }) => void;
    executeSiteToolMock.mockImplementationOnce(
      () => new Promise((resolve) => { resolveFirst = resolve; }),
    );
    const call1: SiteToolCall = {
      id: 'tool-1',
      name: 'lookup_site_facts',
      args: { query: 'voice AI' },
    };
    fakeCaller.emit('toolCall', call1);
    await vi.waitFor(() => {
      expect(getVoiceSessionSnapshot().toolTrace).toHaveLength(1);
    });
    expect(getVoiceSessionSnapshot().toolTrace[0]).toMatchObject({
      id: 'tool-1',
      name: 'lookup_site_facts',
      label: formatVoiceToolLabel('lookup_site_facts', { query: 'voice AI' }),
      status: 'running',
    });

    resolveFirst({ ok: true, spokenText: 'Found facts.' });
    await vi.waitFor(() => {
      expect(getVoiceSessionSnapshot().toolTrace[0]?.status).toBe('ok');
    });
    expect(typeof getVoiceSessionSnapshot().toolTrace[0]?.durationMs).toBe('number');

    // 2. Running -> error
    executeSiteToolMock.mockResolvedValueOnce({ ok: false, spokenText: 'Failed', errorCode: 'err' });
    fakeCaller.emit('toolCall', {
      id: 'tool-2',
      name: 'lookup_site_facts',
      args: { query: 'missing' },
    });
    await vi.waitFor(() => {
      expect(getVoiceSessionSnapshot().toolTrace[1]?.status).toBe('error');
    });

    // 3. Running -> cancelled
    let resolveThird!: (val: { ok: boolean; spokenText: string }) => void;
    executeSiteToolMock.mockImplementationOnce(
      () => new Promise((resolve) => { resolveThird = resolve; }),
    );
    fakeCaller.emit('toolCall', {
      id: 'tool-3',
      name: 'lookup_site_facts',
      args: { query: 'slow' },
    });
    await vi.waitFor(() => {
      expect(getVoiceSessionSnapshot().toolTrace[2]?.status).toBe('running');
    });
    fakeCaller.emit('toolCancellation', ['tool-3']);
    expect(getVoiceSessionSnapshot().toolTrace[2]?.status).toBe('cancelled');
    // Late settlement after cancellation must keep status 'cancelled' and let queue drain.
    resolveThird({ ok: true, spokenText: 'Late' });

    // 4. Ring buffer cap of 6
    executeSiteToolMock.mockResolvedValue({ ok: true, spokenText: 'Done' });
    for (let i = 4; i <= 8; i += 1) {
      fakeCaller.emit('toolCall', {
        id: `tool-${i}`,
        name: 'lookup_site_facts',
        args: { query: `item ${i}` },
      });
    }
    await vi.waitFor(() => {
      const trace = getVoiceSessionSnapshot().toolTrace;
      expect(trace.at(-1)?.id).toBe('tool-8');
      expect(trace.at(-1)?.status).toBe('ok');
    });
    expect(getVoiceSessionSnapshot().toolTrace).toHaveLength(VOICE_TOOL_TRACE_MAX);
    expect(getVoiceSessionSnapshot().toolTrace[0]?.id).toBe('tool-3');

    // 5. Cleared on stop
    stopVoiceSession('user', { force: true });
    expect(getVoiceSessionSnapshot().toolTrace).toEqual([]);
  });
});

describe('chatHandoff one-shot semantics and query prefill', () => {
  beforeEach(() => {
    consumeChatHandoff();
  });

  afterEach(() => {
    vi.useRealTimers();
    consumeChatHandoff();
  });

  it('queues and consumes a prompt once, capping length to 280 chars', () => {
    const longPrompt = `  Tell me about Invoke ${'x'.repeat(400)}  `;
    expect(queueChatHandoff(longPrompt)).toBe(true);
    const first = consumeChatHandoff();
    expect(first).not.toBeNull();
    expect(first!.length).toBe(CHAT_HANDOFF_MAX_LENGTH);
    expect(consumeChatHandoff()).toBeNull();
  });

  it('expires stale handoffs past TTL', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));
    expect(queueChatHandoff('Tell me about Cropio')).toBe(true);
    vi.advanceTimersByTime(CHAT_HANDOFF_TTL_MS + 100);
    expect(consumeChatHandoff()).toBeNull();
  });

  it('reads ?q= query prefill safely without auto-sending', () => {
    expect(readChatQueryPrefill('?q=Tell+me+about+Invoke')).toBe('Tell me about Invoke');
    expect(readChatQueryPrefill('?other=1')).toBeNull();
    expect(readChatQueryPrefill('')).toBeNull();
  });
});

describe('chat trace privacy and stream payload compatibility', () => {
  it('excludes secret/matrix/puzzle facts from public fact summaries', () => {
    const summaries = toSafePublicFactSummaries([
      { id: 'project-invoke', slug: 'invoke' },
      { id: 'site-matrix-puzzle' },
      { id: 'admin-password-hint' },
      { id: 'resume-microsoft' },
    ]);
    expect(summaries).toEqual([
      { id: 'project-invoke', title: 'Invoke' },
      { id: 'resume-microsoft', title: 'Microsoft' },
    ]);
  });

  it('reads NDJSON trace + delta + done events while preserving ChatReplyPayload fields', async () => {
    const encoder = new TextEncoder();
    const lines = [
      JSON.stringify({ type: 'trace', step: { kind: 'facts', label: 'Retrieved 2 facts', detail: 'Invoke, Microsoft', status: 'ok' } }),
      JSON.stringify({ type: 'delta', text: 'Hello ' }),
      JSON.stringify({ type: 'delta', text: 'world!' }),
      JSON.stringify({
        type: 'done',
        reply: 'Hello world!',
        action: null,
        signature: 'sig-123',
        modelId: 'qwen-3.8-27b',
        trace: [
          { kind: 'facts', label: 'Retrieved 2 facts', detail: 'Invoke, Microsoft', status: 'ok' },
          { kind: 'model', label: 'Model: groq-primary', status: 'ok' },
        ],
      }),
    ].join('\n') + '\n';

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(lines));
        controller.close();
      },
    });

    const deltas: string[] = [];
    const traceEvents: string[] = [];
    const payload = await readChatStream(
      stream,
      (delta) => deltas.push(delta),
      (step) => traceEvents.push(step.label),
    );

    expect(deltas.join('')).toBe('Hello world!');
    expect(traceEvents).toEqual(['Retrieved 2 facts']);
    expect(payload).toEqual({
      reply: 'Hello world!',
      action: null,
      signature: 'sig-123',
      modelId: 'qwen-3.8-27b',
      degraded: undefined,
      fallbackReason: undefined,
      trace: [
        { kind: 'facts', label: 'Retrieved 2 facts', detail: 'Invoke, Microsoft', status: 'ok' },
        { kind: 'model', label: 'Model: groq-primary', status: 'ok' },
      ],
    });
  });
});

describe('AskAiButton onBeforeAction', () => {
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    consumeChatHandoff();
    resetVoiceSessionRuntimeForTests();
  });

  afterEach(() => {
    stopVoiceSession('user', { force: true });
    resetVoiceSessionRuntimeForTests();
    consumeChatHandoff();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('invokes onBeforeAction before requesting voice mode and before queuing chat handoff', async () => {
    const order: string[] = [];
    const onBeforeAction = vi.fn(() => {
      order.push('before');
    });

    const fakeCaller = createFakeCaller();
    bindVoiceSessionHost({
      router: {
        push: vi.fn(),
        replace: vi.fn(),
        prefetch: vi.fn(),
        back: vi.fn(),
        forward: vi.fn(),
        refresh: vi.fn(),
      } as never,
      setTheme: vi.fn(),
      resolvedTheme: 'light',
      discoActive: false,
      pathname: '/projects',
    });
    setVoiceSessionRuntimeDepsForTests({
      createCaller: () => fakeCaller.caller,
      createPlayback: () => createFakePlayback(),
      startCapture: async () => ({ stop: vi.fn() }),
      fetchSession: async () => {
        order.push('voice');
        return createFakeSessionHandle();
      },
    });

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        React.createElement(AskAiButton, {
          topic: 'projects',
          source: 'generic',
          focus: { kind: 'project', id: 'invoke' },
          chatPrompt: 'Tell me about Invoke',
          label: 'Ask AI Dhruv about Invoke',
          onBeforeAction,
        }),
      );
    });

    const talkBtn = renderer.root.findByType('button');
    await act(async () => {
      talkBtn.props.onClick();
    });
    await vi.waitFor(() => {
      expect(order).toContain('voice');
    });
    expect(onBeforeAction).toHaveBeenCalledTimes(1);
    expect(order[0]).toBe('before');

    const chatLink = renderer.root.findByType('a');
    await act(async () => {
      chatLink.props.onNavigate();
    });
    expect(onBeforeAction).toHaveBeenCalledTimes(2);
    expect(onBeforeAction.mock.calls).toEqual([['voice'], ['chat']]);
    expect(consumeChatHandoff()).toBe('Tell me about Invoke');

    await act(async () => renderer.unmount());
  });
});
