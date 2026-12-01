"use client";

import { useEffect, useState } from 'react';
import { APP_VERSION, TAPE_STYLE } from '@/lib/constants';
import { PROJECTS } from '@/lib/projects';
import { SITE_TOOL_NAMES } from '@/lib/siteTools';
import { CHAT_MODELS } from '@/lib/chatModels';
import {
  isLocalChatModelHealthy,
  refreshChatModelStatus,
  type ChatModelStatusSnapshot,
} from '@/lib/chatModelStatus';
import { TERMINAL_COLORS } from '@/lib/designTokens';
import { cn } from '@/lib/utils';

export type ArchOutputVariant = 'terminal' | 'sheet';

export interface ArchOutputProps {
  variant?: ArchOutputVariant;
  className?: string;
}

type VoiceHealthBadge = 'loading' | 'online' | 'unconfigured' | 'unavailable';

interface LlmHealthSummary {
  status: 'loading' | 'ready' | 'unavailable';
  healthy: number;
  degraded: number;
  offline: number;
  localHealthy: boolean | null;
  localModelName: string | null;
}

interface TopologyNode {
  readonly id: string;
  readonly layer: string;
  readonly summary: string;
}

const VERSION_LABEL = APP_VERSION.startsWith('v') ? APP_VERSION : `v${APP_VERSION}`;

const TOPOLOGY_NODES: readonly TopologyNode[] = [
  {
    id: 'edge',
    layer: 'Edge',
    summary: 'Cloudflare Edge (HTTP/3, Zstd, 1h HTML cache, Early Hints)',
  },
  {
    id: 'proxy',
    layer: 'Reverse Proxy',
    summary: 'Nginx (RSC-safe proxy_cache + /resources immutable)',
  },
  {
    id: 'runtime',
    layer: 'Runtime',
    summary: `3× Oracle Linux VMs · Docker Next.js 16 Standalone (${VERSION_LABEL})`,
  },
  {
    id: 'data-ai',
    layer: 'Data & AI',
    summary: `${PROJECTS.length} projects · ${SITE_TOOL_NAMES.length} voice/chat tools · ${CHAT_MODELS.length} chat LLMs · prebuilt RAG embeddings · GitHub Issues guestbook`,
  },
];

// Pure ASCII so Fira Code's subset renders without missing box-drawing glyphs.
const TERMINAL_FLOW = '[Browser] -> [Cloudflare] -> [Nginx] -> [3x VMs] -> [AI / RAG / GitHub]';
const TERMINAL_DIVIDER = '-'.repeat(56);

const INITIAL_LLM_HEALTH: LlmHealthSummary = {
  status: 'loading',
  healthy: 0,
  degraded: 0,
  offline: 0,
  localHealthy: null,
  localModelName: null,
};

const UNAVAILABLE_LLM_HEALTH: LlmHealthSummary = {
  status: 'unavailable',
  healthy: 0,
  degraded: 0,
  offline: 0,
  localHealthy: null,
  localModelName: null,
};

function parseVoiceHealth(payload: unknown): VoiceHealthBadge {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return 'unavailable';
  }
  const record = payload as Record<string, unknown>;
  if (record.ok === true) return 'online';
  if (record.configured === false) return 'unconfigured';
  return 'unavailable';
}

function summarizeChatModelStatus(snapshot: ChatModelStatusSnapshot): LlmHealthSummary {
  let healthy = 0;
  let degraded = 0;
  let offline = 0;

  for (const model of CHAT_MODELS) {
    const isConfiguredUnavailable = snapshot.configuredUnavailableModelIds.includes(model.id);
    const hasAdvisoryOrRuntimeIssue =
      snapshot.advisoryIssueModelIds.includes(model.id) ||
      snapshot.issueModelIds.includes(model.id);

    if (model.provider === 'local') {
      const localOk = isLocalChatModelHealthy(model, snapshot.local);
      if (isConfiguredUnavailable || !localOk) {
        offline += 1;
      } else if (hasAdvisoryOrRuntimeIssue) {
        degraded += 1;
      } else {
        healthy += 1;
      }
      continue;
    }

    if (isConfiguredUnavailable) {
      offline += 1;
    } else if (hasAdvisoryOrRuntimeIssue) {
      degraded += 1;
    } else {
      healthy += 1;
    }
  }

  return {
    status: 'ready',
    healthy,
    degraded,
    offline,
    localHealthy: snapshot.local ? snapshot.local.healthy : null,
    localModelName: snapshot.local?.modelName ?? null,
  };
}

function getVoiceBadgeLabel(status: VoiceHealthBadge): string {
  switch (status) {
    case 'loading':
      return 'checking...';
    case 'online':
      return 'online';
    case 'unconfigured':
      return 'unconfigured';
    case 'unavailable':
      return 'status unavailable';
  }
}

function getLocalBadgeLabel(health: LlmHealthSummary): string {
  if (health.status === 'loading') return 'checking...';
  if (health.status === 'unavailable' || health.localHealthy === null) return 'status unavailable';
  if (health.localHealthy) {
    return health.localModelName ? `online (${health.localModelName})` : 'online';
  }
  return 'offline';
}

export default function ArchOutput({
  variant = 'terminal',
  className,
}: ArchOutputProps): React.ReactElement {
  const [voiceStatus, setVoiceStatus] = useState<VoiceHealthBadge>('loading');
  const [llmHealth, setLlmHealth] = useState<LlmHealthSummary>(INITIAL_LLM_HEALTH);

  useEffect(() => {
    const controller = new AbortController();
    let active = true;

    const voicePromise: Promise<VoiceHealthBadge> = fetch('/api/voice/health', {
      signal: controller.signal,
      cache: 'no-store',
    })
      .then(async (response) => {
        if (!response.ok) return 'unavailable' as const;
        const payload: unknown = await response.json();
        return parseVoiceHealth(payload);
      })
      .catch(() => 'unavailable' as const);

    const llmPromise: Promise<LlmHealthSummary> = refreshChatModelStatus()
      .then((snapshot) => summarizeChatModelStatus(snapshot))
      .catch(() => UNAVAILABLE_LLM_HEALTH);

    void Promise.all([voicePromise, llmPromise]).then(([nextVoice, nextLlm]) => {
      if (!active || controller.signal.aborted) return;
      setVoiceStatus(nextVoice);
      setLlmHealth(nextLlm);
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, []);

  if (variant === 'sheet') {
    return (
      <section
        aria-label="How this site runs — production architecture and live status"
        className={cn(
          'sheet-material relative rounded-sm border border-[var(--c-ink-faint)] p-5 sm:p-6 shadow-sm',
          className,
        )}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-3 left-1/2 h-6 w-24 -translate-x-1/2 -rotate-1 opacity-85"
          style={TAPE_STYLE}
        />

        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-dashed border-[var(--c-ink-faint)] pb-3">
          <div>
            <h3 className="font-hand text-2xl sm:text-3xl font-bold text-[var(--c-heading)]">
              How This Site Runs
            </h3>
            <p className="font-hand text-sm sm:text-base text-[var(--c-ink-muted)]">
              Production topology &amp; live backend telemetry
            </p>
          </div>
          <span className="font-code text-xs px-2 py-0.5 rounded border border-[var(--c-ink-faint)] text-[var(--c-ink-muted)]">
            {VERSION_LABEL}
          </span>
        </div>

        <ol className="mt-4 space-y-2.5">
          {TOPOLOGY_NODES.map((node, index) => (
            <li key={node.id} className="relative">
              <div className="rounded-sm border border-dashed border-[var(--c-ink-faint)] px-3.5 py-2.5">
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                  <span className="font-code text-xs font-semibold uppercase tracking-wider text-[var(--c-heading)]">
                    {String(index + 1).padStart(2, '0')} · {node.layer}
                  </span>
                  <span className="font-code text-xs sm:text-sm text-[var(--c-ink)]">
                    {node.summary}
                  </span>
                </div>
              </div>
              {index < TOPOLOGY_NODES.length - 1 ? (
                <div
                  aria-hidden="true"
                  className="pl-4 py-0.5 font-code text-xs text-[var(--c-ink-muted)] select-none"
                >
                  ↓
                </div>
              ) : null}
            </li>
          ))}
        </ol>

        <div className="mt-5 border-t border-dashed border-[var(--c-ink-faint)] pt-4">
          <p className="font-hand text-lg font-bold text-[var(--c-heading)] mb-2.5">
            Live Backend Status
          </p>
          <div className="flex flex-wrap gap-2 font-code text-xs">
            <span
              data-testid="arch-voice-badge"
              className={cn(
                'inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-1',
                voiceStatus === 'online'
                  ? 'border-emerald-600/40 bg-emerald-500/15 text-emerald-900 [[data-notes=sticky].dark_&]:text-emerald-200'
                  : voiceStatus === 'unconfigured'
                    ? 'border-amber-600/40 bg-amber-500/15 text-amber-900 [[data-notes=sticky].dark_&]:text-amber-200'
                    : 'border-[var(--c-ink-faint)] bg-transparent text-[var(--c-ink-muted)]',
              )}
            >
              <span className="font-semibold">Voice (Gemini Live):</span>
              <span>{getVoiceBadgeLabel(voiceStatus)}</span>
            </span>

            <span
              data-testid="arch-llm-badge"
              className={cn(
                'inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-1',
                llmHealth.status === 'ready' && llmHealth.healthy > 0
                  ? 'border-emerald-600/40 bg-emerald-500/15 text-emerald-900 [[data-notes=sticky].dark_&]:text-emerald-200'
                  : 'border-[var(--c-ink-faint)] bg-transparent text-[var(--c-ink-muted)]',
              )}
            >
              <span className="font-semibold">Chat LLMs:</span>
              <span>
                {llmHealth.status === 'loading'
                  ? 'checking...'
                  : llmHealth.status === 'unavailable'
                    ? 'status unavailable'
                    : `${llmHealth.healthy} healthy · ${llmHealth.degraded} degraded · ${llmHealth.offline} offline`}
              </span>
            </span>

            <span
              data-testid="arch-local-badge"
              className={cn(
                'inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-1',
                llmHealth.localHealthy === true
                  ? 'border-emerald-600/40 bg-emerald-500/15 text-emerald-900 [[data-notes=sticky].dark_&]:text-emerald-200'
                  : 'border-[var(--c-ink-faint)] bg-transparent text-[var(--c-ink-muted)]',
              )}
            >
              <span className="font-semibold">Self-Hosted LLM:</span>
              <span>{getLocalBadgeLabel(llmHealth)}</span>
            </span>
          </div>
        </div>
      </section>
    );
  }

  return (
    <div
      role="region"
      aria-label="How this site runs — production architecture and live status"
      className={cn('font-code text-xs md:text-sm leading-relaxed space-y-1.5', className)}
    >
      <div className={cn('font-bold flex flex-wrap items-baseline gap-2', TERMINAL_COLORS.prompt)}>
        <span>how this site runs</span>
        <span className="text-gray-500 font-normal">[{VERSION_LABEL}]</span>
      </div>

      <pre
        aria-hidden="true"
        className="text-sky-300/90 overflow-x-auto select-none [font-variant-ligatures:none]"
      >
        {TERMINAL_FLOW}
      </pre>

      <div aria-hidden="true" className="text-gray-600 select-none overflow-hidden">
        {TERMINAL_DIVIDER}
      </div>

      <dl className={cn('space-y-1', TERMINAL_COLORS.output)}>
        {TOPOLOGY_NODES.map((node) => (
          <div key={node.id} className="grid grid-cols-1 sm:grid-cols-[8.5rem_1fr] gap-x-2">
            <dt className={cn('font-semibold', TERMINAL_COLORS.prompt)}>{node.layer}:</dt>
            <dd className="min-w-0">{node.summary}</dd>
          </div>
        ))}
      </dl>

      <div aria-hidden="true" className="text-gray-600 select-none overflow-hidden">
        {TERMINAL_DIVIDER}
      </div>

      <div className="space-y-1">
        <div className="grid grid-cols-1 sm:grid-cols-[12rem_1fr] gap-x-2" data-testid="arch-voice-badge">
          <span className="text-gray-400">Voice Agent (Gemini Live):</span>
          <span
            className={cn(
              voiceStatus === 'online'
                ? 'text-emerald-400 font-semibold'
                : voiceStatus === 'unconfigured'
                  ? 'text-amber-300'
                  : 'text-gray-500',
            )}
          >
            {getVoiceBadgeLabel(voiceStatus)}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-[12rem_1fr] gap-x-2" data-testid="arch-llm-badge">
          <span className="text-gray-400">Cloud &amp; Local LLMs:</span>
          <span className={llmHealth.status === 'ready' ? 'text-gray-200' : 'text-gray-500'}>
            {llmHealth.status === 'loading'
              ? 'checking...'
              : llmHealth.status === 'unavailable'
                ? 'status unavailable'
                : `${llmHealth.healthy} healthy · ${llmHealth.degraded} degraded · ${llmHealth.offline} offline`}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-[12rem_1fr] gap-x-2" data-testid="arch-local-badge">
          <span className="text-gray-400">Self-Hosted LLM:</span>
          <span
            className={cn(
              llmHealth.localHealthy === true
                ? 'text-emerald-400 font-semibold'
                : llmHealth.localHealthy === false
                  ? 'text-amber-300'
                  : 'text-gray-500',
            )}
          >
            {getLocalBadgeLabel(llmHealth)}
          </span>
        </div>
      </div>
    </div>
  );
}
