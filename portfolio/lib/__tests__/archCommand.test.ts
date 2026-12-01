import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppRouterInstance } from 'next/dist/shared/lib/app-router-context.shared-runtime';
import { TERMINAL_COMMAND_NAMES, TERMINAL_COMMAND_NAME_SET } from '@/lib/terminalCommandNames';
import {
  SITE_TOOL_NAMES,
  VOICE_SAFE_TERMINAL_COMMANDS,
  isVoiceSafeTerminalCommand,
} from '@/lib/siteTools';
import { PROJECTS } from '@/lib/projects';
import { CHAT_MODELS } from '@/lib/chatModels';
import type { ChatModelStatusSnapshot } from '@/lib/chatModelStatus';
import { createCommandRegistry } from '@/lib/terminalCommands';

const { mockRefreshChatModelStatus } = vi.hoisted(() => ({
  mockRefreshChatModelStatus: vi.fn<() => Promise<ChatModelStatusSnapshot>>(),
}));

vi.mock('@/lib/chatModelStatus', async () => {
  const actual = await vi.importActual<typeof import('@/lib/chatModelStatus')>('@/lib/chatModelStatus');
  return {
    ...actual,
    refreshChatModelStatus: mockRefreshChatModelStatus,
  };
});

import ArchOutput from '@/components/ArchOutput';

const renderers: TestRenderer.ReactTestRenderer[] = [];

function extractText(node: TestRenderer.ReactTestInstance | string): string {
  if (typeof node === 'string') return node;
  return node.children
    .map((child) => (typeof child === 'string' ? child : extractText(child)))
    .join('');
}

async function renderArch(props: React.ComponentProps<typeof ArchOutput> = {}) {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(React.createElement(ArchOutput, props));
    await Promise.resolve();
    await Promise.resolve();
  });
  renderers.push(renderer);
  return renderer;
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mockRefreshChatModelStatus.mockReset();
});

afterEach(async () => {
  for (const renderer of renderers.splice(0)) {
    await act(async () => renderer.unmount());
  }
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('arch and notes terminal command registration', () => {
  it.each(['arch', 'notes'] as const)('registers %s in terminal and voice-safe command lists', (cmd) => {
    expect(TERMINAL_COMMAND_NAMES).toContain(cmd);
    expect(TERMINAL_COMMAND_NAME_SET.has(cmd)).toBe(true);
    expect(VOICE_SAFE_TERMINAL_COMMANDS).toContain(cmd);
    expect(isVoiceSafeTerminalCommand(cmd)).toBe(true);
  });

  it('wires arch and notes handlers in createCommandRegistry', () => {
    vi.useFakeTimers();
    const push = vi.fn();
    const router = { push } as unknown as AppRouterInstance;
    const registry = createCommandRegistry(router);

    expect(typeof registry.arch).toBe('function');
    expect(typeof registry.notes).toBe('function');

    const archResult = registry.arch([]);
    expect(React.isValidElement((archResult as { output: React.ReactNode }).output)).toBe(true);

    const notesResult = registry.notes([]) as { output: React.ReactNode; action?: () => void };
    expect(notesResult.output).toBe('Navigating to notes...');
    notesResult.action?.();
    vi.runAllTimers();
    expect(push).toHaveBeenCalledWith('/notes');
  });
});

describe('ArchOutput', () => {
  it.each(['terminal', 'sheet'] as const)(
    'renders dynamic topology and live status badges in %s variant',
    async (variant) => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ ok: true, configured: true }),
      });
      vi.stubGlobal('fetch', fetchMock);

      mockRefreshChatModelStatus.mockResolvedValue({
        local: {
          healthy: true,
          modelName: 'Qwen3.5-4B',
          models: ['Qwen3.5-4B'],
        },
        configuredUnavailableModelIds: ['deepseek-v4.1-flash'],
        deploymentCanaryModelIds: [],
        advisoryIssueModelIds: ['minimax-m3.1-flash'],
        issueModelIds: [],
      });

      const view = await renderArch({ variant });
      const text = extractText(view.root);

      expect(fetchMock).toHaveBeenCalledWith(
        '/api/voice/health',
        expect.objectContaining({ signal: expect.any(AbortSignal), cache: 'no-store' }),
      );
      expect(mockRefreshChatModelStatus).toHaveBeenCalledTimes(1);

      expect(text).toContain('Cloudflare Edge (HTTP/3, Zstd, 1h HTML cache, Early Hints)');
      expect(text).toContain('Nginx (RSC-safe proxy_cache + /resources immutable)');
      expect(text).toContain('3× Oracle Linux VMs · Docker Next.js 16 Standalone');
      expect(text).toContain(
        `${PROJECTS.length} projects · ${SITE_TOOL_NAMES.length} voice/chat tools · ${CHAT_MODELS.length} chat LLMs · prebuilt RAG embeddings · GitHub Issues guestbook`,
      );

      const voiceBadge = extractText(view.root.findByProps({ 'data-testid': 'arch-voice-badge' }));
      const llmBadge = extractText(view.root.findByProps({ 'data-testid': 'arch-llm-badge' }));
      const localBadge = extractText(view.root.findByProps({ 'data-testid': 'arch-local-badge' }));

      expect(voiceBadge).toContain('online');
      // 4 cloud models: 2 healthy (qwen-3.8-27b, nemotron), 1 degraded (minimax), 1 offline (deepseek)
      // 3 local models: 1 healthy (qwen-3.5-4b-local), 2 offline (lfm3-1.7b-local, lfm3-omni-local)
      expect(llmBadge).toContain('3 healthy · 1 degraded · 3 offline');
      expect(localBadge).toContain('online (Qwen3.5-4B)');
    },
  );

  it('shows unconfigured voice and offline local model when reported by backends', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ ok: false, configured: false, reason: 'missing key' }),
      }),
    );

    mockRefreshChatModelStatus.mockResolvedValue({
      local: { healthy: false, modelName: 'Qwen3.5-4B', models: [] },
      configuredUnavailableModelIds: [],
      deploymentCanaryModelIds: [],
      advisoryIssueModelIds: [],
      issueModelIds: [],
    });

    const view = await renderArch({ variant: 'terminal' });
    const voiceBadge = extractText(view.root.findByProps({ 'data-testid': 'arch-voice-badge' }));
    const localBadge = extractText(view.root.findByProps({ 'data-testid': 'arch-local-badge' }));

    expect(voiceBadge).toContain('unconfigured');
    expect(localBadge).toContain('offline');
  });

  it('degrades gracefully to status unavailable when health fetches fail', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
    mockRefreshChatModelStatus.mockRejectedValue(new Error('rate limited'));

    const view = await renderArch({ variant: 'terminal' });
    const voiceBadge = extractText(view.root.findByProps({ 'data-testid': 'arch-voice-badge' }));
    const llmBadge = extractText(view.root.findByProps({ 'data-testid': 'arch-llm-badge' }));
    const localBadge = extractText(view.root.findByProps({ 'data-testid': 'arch-local-badge' }));

    expect(voiceBadge).toContain('status unavailable');
    expect(llmBadge).toContain('status unavailable');
    expect(localBadge).toContain('status unavailable');
  });

  it('aborts the voice health request on unmount', async () => {
    let capturedSignal: AbortSignal | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn((_url: string, init?: RequestInit) => {
        capturedSignal = init?.signal ?? undefined;
        return new Promise(() => {});
      }),
    );
    mockRefreshChatModelStatus.mockImplementation(() => new Promise(() => {}));

    const view = await renderArch({ variant: 'sheet' });
    expect(capturedSignal?.aborted).toBe(false);

    await act(async () => {
      view.unmount();
    });
    renderers.pop();
    expect(capturedSignal?.aborted).toBe(true);
  });
});
