// app/api/chat/route.ts — Server-side proxy for LLM API (keeps API key secret)
import OpenAI from 'openai';
import { NextRequest } from 'next/server';
import { getActionFallbackReply, type ActionExecution } from '@/lib/actions';
import { resolveAcceptedOffer, resolveChatIntent } from '@/lib/chatActionRouter';
import { selectRecentChatHistory, signAssistantMessage, verifyAssistantMessage } from '@/lib/chatHistory.server';
import {
  buildDhruvSystemPromptParts,
  hasActionIntent,
  type PublicFactSummary,
} from '@/lib/chatContext.server';
import { finalizeAssistantReplyText, sanitizeAssistantReplyText } from '@/lib/chatSanitization';
import { CHAT_TOOLS, toolCallsToAction, type RawToolCall } from '@/lib/chatTools';
import { CHAT_CONFIG, getContextualFallback } from '@/lib/chatContext';
import {
  DEFAULT_CHAT_MODEL_ID,
  getChatModel,
  isChatModelId,
  isLocalChatModelId,
  type ChatImageInputOrder,
  type ChatModelId,
} from '@/lib/chatModels';
import {
  CHAT_STREAM_CONTENT_TYPE,
  type ChatImage,
  type ChatReplyPayload,
  type ChatStreamEvent,
  type ChatTraceStep,
  type ClientChatMessage,
  type SanitizedChatMessage,
} from '@/lib/chatTransport';
import { readJsonObjectOrError } from '@/lib/boundedJson.server';
import {
  LLM_MAIN_RESPONSE_TIMEOUT_MS,
  LLM_PROVIDER_FALLBACK_RESERVE_MS,
  LLM_PROVIDER_TIMEOUT_MS,
  RATE_LIMIT_CONFIG,
  isRawLogEnabled,
  stripThinkTags,
} from '@/lib/llmConfig';
import { createProviderClient, getChatProviders, type LLMProvider } from '@/lib/llmProviders.server';
import { createServerRateLimiter, getClientIP } from '@/lib/serverRateLimit';
import { validateOrigin } from '@/lib/validateOrigin';
import { isClientChatMessage } from '@/lib/chatMessageSchema';
import { REPLY_TOKEN_CAP, classifyReplyLength } from '@/lib/replyLength';

export const runtime = 'nodejs';

interface ProviderCallResult {
  reply: string;
  action: ActionExecution | null;
  modelId: ChatModelId | 'legacy';
}

interface ProviderPrompt {
  system: OpenAI.Chat.Completions.ChatCompletionSystemMessageParam[];
  conversation: SanitizedChatMessage[];
  /** Per-turn context sent as a system message after the visitor's latest message. */
  trailingSystem?: string;
  factSummaries?: readonly PublicFactSummary[];
}

function formatChatActionTraceLabel(action: ActionExecution): string {
  if (action.projectSlug) return `Opened project: ${action.projectSlug}`;
  if (action.navigateTo) return `Navigated to ${action.navigateTo}`;
  if (action.themeAction) {
    if (action.themeAction === 'disco') return 'Started disco mode';
    if (action.themeAction === 'disco-off') return 'Stopped disco mode';
    return `Switched theme (${action.themeAction})`;
  }
  if (action.voiceSessionAction) return 'Started voice mode';
  if (action.feedbackAction) return 'Opened feedback';
  if (action.openUrls?.length) return 'Opened link';
  if (action.fieldFill) return `Filled ${action.fieldFill.field}`;
  if (action.preferenceAction) return `Updated ${action.preferenceAction.key}`;
  if (action.guestbookSubmit) return 'Submitted guestbook note';
  return 'Ran site action';
}

type ProviderFailureCode =
  | 'invalid-provider-response'
  | 'provider-busy'
  | 'provider-error'
  | 'provider-timeout'
  | 'request-aborted'
  | 'server-deadline-exceeded';

type FallbackReason =
  | 'all-providers-failed'
  | 'invalid-provider-response'
  | 'no-providers-configured'
  | 'provider-busy'
  | 'provider-timeout'
  | 'request-aborted'
  | 'server-deadline-exceeded';

const BUSY_FALLBACK_REPLY = "A lot of people are chatting with me right now, so my brain is in a queue. Give it a few seconds and ask again, or switch models in Settings for a quicker reply!";
// Small models otherwise read first-person facts in the user turn as the visitor talking about themselves.
const TURN_CONTEXT_HEADER = 'Your own notes for this reply (not written by the visitor; never mention them):';
const TURN_MESSAGE_HEADER = "Visitor's message:";
const LOCAL_MODEL_HISTORY_BUDGET = { maxMessages: 9, maxChars: 1_600 };

const chatRateLimiter = createServerRateLimiter({ ...RATE_LIMIT_CONFIG.chat, maxTrackedIPs: 500, cleanupInterval: 50 });
const MAX_CHAT_BODY_BYTES = 300_000;
const MAX_IMAGE_BYTES = 180 * 1024;
const INVALID_PROVIDER_RESPONSE_RETRY_TIMEOUT_MS = 20_000;
const MIN_INVALID_PROVIDER_RESPONSE_RETRY_MS = 2_000;

function sanitizeConversation(messages: ClientChatMessage[]): SanitizedChatMessage[] {
  const sanitized: SanitizedChatMessage[] = [];

  for (const message of messages) {
    if (message.role === 'user') {
      sanitized.push({
        role: 'user',
        content: message.content.slice(0, CHAT_CONFIG.maxUserMessageLength),
      });
      continue;
    }

    const verified = verifyAssistantMessage({
      role: 'assistant',
      content: message.content,
      signature: message.signature,
      action: message.action ?? null,
    });

    if (!verified) {
      continue;
    }

    sanitized.push({
      ...verified,
      content: verified.content.slice(0, 700),
    });
  }

  return sanitized;
}

function compactOlderReplies(messages: SanitizedChatMessage[]): SanitizedChatMessage[] {
  const lastReplyIndex = messages.findLastIndex((message) => message.role === 'assistant');
  return messages.map((message, index) => (
    message.role === 'assistant' && index < lastReplyIndex
      ? { ...message, content: /^[\s\S]*?[.!?~](?=\s|$)/.exec(message.content)?.[0] ?? message.content }
      : message
  ));
}

function toProviderMessages(
  messages: SanitizedChatMessage[],
  image: ChatImage | undefined,
  imageInputOrder: ChatImageInputOrder | undefined,
): OpenAI.Chat.Completions.ChatCompletionMessageParam[] {
  const latestUserIndex = image
    ? messages.reduce((latest, message, index) => (message.role === 'user' ? index : latest), -1)
    : -1;

  return messages.map(({ role, content }, index) => {
    if (index !== latestUserIndex) return { role, content };

    return {
      role: 'user',
      content: imageInputOrder === 'image-first' ? [
        { type: 'image_url', image_url: { url: image!.dataUrl } },
        { type: 'text', text: content },
      ] : [
        { type: 'text', text: content },
        { type: 'image_url', image_url: { url: image!.dataUrl } },
      ],
    } as OpenAI.Chat.Completions.ChatCompletionUserMessageParam;
  });
}

function normalizeProviderConversation(messages: SanitizedChatMessage[]): SanitizedChatMessage[] {
  const normalized: SanitizedChatMessage[] = [];

  for (const message of messages) {
    if (message.role === 'assistant' && normalized.length === 0) {
      continue;
    }

    const previous = normalized.at(-1);
    if (previous?.role === message.role) {
      previous.content = `${previous.content}\n\n${message.content}`;
      continue;
    }

    normalized.push({ ...message });
  }

  while (normalized.at(-1)?.role === 'assistant') {
    normalized.pop();
  }

  return normalized;
}

function withTurnContext(messages: SanitizedChatMessage[], context: string): SanitizedChatMessage[] {
  const last = messages.at(-1);
  if (!last || last.role !== 'user') return messages;
  return [
    ...messages.slice(0, -1),
    { ...last, content: `${TURN_CONTEXT_HEADER}\n${context}\n\n${TURN_MESSAGE_HEADER}\n${last.content}` },
  ];
}

function getValidatedImage(value: unknown): ChatImage | null | 'invalid' {
  if (value === undefined) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value) || typeof (value as { dataUrl?: unknown }).dataUrl !== 'string') {
    return 'invalid';
  }

  const dataUrl = (value as { dataUrl: string }).dataUrl;
  const match = /^data:image\/(?:jpeg|png|webp);base64,((?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?)$/.exec(dataUrl);
  if (!match || !match[1]) return 'invalid';

  const decodedBytes = Buffer.from(match[1], 'base64');
  if (decodedBytes.byteLength > MAX_IMAGE_BYTES) return 'invalid';

  return { dataUrl };
}

function getOrderedProviders(
  primary: LLMProvider | null,
  fallbacks: LLMProvider[],
): LLMProvider[] {
  const seen = new Set<string>();

  return [primary, ...fallbacks]
    .filter((provider): provider is LLMProvider => provider != null)
    .filter((provider) => {
      const key = `${provider.baseURL}::${provider.model}::${provider.apiKey}`;
      if (seen.has(key)) {
        return false;
      }

      seen.add(key);
      return true;
    });
}

function createFallbackPayload(
  latestUserMessage: string,
  reason?: FallbackReason,
  trace?: ChatTraceStep[],
): ChatReplyPayload {
  const reply = finalizeAssistantReplyText(
    reason === 'provider-busy' ? BUSY_FALLBACK_REPLY : getContextualFallback(latestUserMessage),
  );
  return {
    reply,
    action: null,
    degraded: true,
    signature: signAssistantMessage(reply, null),
    ...(reason ? { fallbackReason: reason } : {}),
    ...(trace && trace.length > 0 ? { trace } : {}),
  };
}

function createFallbackResponse(
  latestUserMessage: string,
  reason?: FallbackReason,
) {
  return createReplyResponse(createFallbackPayload(latestUserMessage, reason));
}

function getFallbackReason(
  providerFailureCodes: ProviderFailureCode[],
  requestSignal: AbortSignal,
  routeDeadlineSignal: AbortSignal,
): FallbackReason {
  if (requestSignal.aborted) return 'request-aborted';
  if (routeDeadlineSignal.aborted) return 'server-deadline-exceeded';
  if (providerFailureCodes.length > 0 && providerFailureCodes.every((code) => code === 'provider-timeout')) {
    return 'provider-timeout';
  }
  if (providerFailureCodes.length > 0 && providerFailureCodes.every((code) => code === 'provider-busy')) {
    return 'provider-busy';
  }
  if (providerFailureCodes.length > 0 && providerFailureCodes.every((code) => code === 'invalid-provider-response')) {
    return 'invalid-provider-response';
  }
  return 'all-providers-failed';
}

export async function POST(request: NextRequest) {
  const routeDeadlineController = new AbortController();
  const routeDeadlineAt = Date.now() + LLM_MAIN_RESPONSE_TIMEOUT_MS;
  const routeDeadlineTimeout = setTimeout(
    () => routeDeadlineController.abort('server-deadline-exceeded'),
    LLM_MAIN_RESPONSE_TIMEOUT_MS,
  );
  // A streamed reply outlives this handler, so the stream clears the deadline when it settles.
  let streamOwnsDeadline = false;
  const streamCancelController = new AbortController();
  const routeSignal = AbortSignal.any([request.signal, routeDeadlineController.signal, streamCancelController.signal]);

  try {
    // Block cross-origin requests (prevents LLM credit abuse from other sites)
    const originError = validateOrigin(request, { requireOrigin: true });
    if (originError) return originError;

    // Get client IP for rate limiting
    const ip = getClientIP(request);

    const { limited, retryAfter } = chatRateLimiter.check(ip);
    if (limited) {
      return Response.json(
        { error: `Rate limited. Try again in ${retryAfter} seconds.` },
        { status: 429, headers: { 'Retry-After': String(retryAfter) } }
      );
    }

    const body = await readJsonObjectOrError<{ messages?: unknown; model?: unknown; image?: unknown; stream?: unknown }>(request, MAX_CHAT_BODY_BYTES, routeSignal);
    if (body instanceof Response) return body;

    const selectedModelId = body.model === undefined
      ? DEFAULT_CHAT_MODEL_ID
      : isChatModelId(body.model)
        ? body.model
        : null;
    if (!selectedModelId) {
      return Response.json({ error: 'Unsupported chat model' }, { status: 400 });
    }

    const selectedModel = getChatModel(selectedModelId);
    const isLocalModel = isLocalChatModelId(selectedModelId);
    const image = getValidatedImage(body.image);
    if (image === 'invalid') {
      return Response.json({ error: 'Image must be a JPEG, PNG, or WebP data URL under 180 KB' }, { status: 400 });
    }
    if (image && !selectedModel?.supportsImages) {
      return Response.json({ error: 'The selected model does not support images' }, { status: 400 });
    }

    const userMessages = body.messages;

    if (!userMessages || !Array.isArray(userMessages) || userMessages.length === 0) {
      return Response.json({ error: 'Messages are required' }, { status: 400 });
    }

    const validMessages = sanitizeConversation(userMessages.filter(isClientChatMessage));

    const userMsgCount = validMessages.filter(m => m.role === 'user').length;
    if (userMsgCount > 25) {
      return Response.json(
        { error: 'Conversation is too long. Please clear and start a new chat.' },
        { status: 400 }
      );
    }

    // Select a signed, bounded recent history after assistant verification.
    // The CPU-hosted local model pays for every history token in prompt time, so older replies
    // shrink to one sentence and the visitor's own recent turns (and instructions) stay in view.
    const sanitized = selectRecentChatHistory(
      isLocalModel ? compactOlderReplies(validMessages) : validMessages,
      isLocalModel ? LOCAL_MODEL_HISTORY_BUDGET : undefined,
    );

    if (sanitized.length === 0) {
      return Response.json({ error: 'At least one user message is required' }, { status: 400 });
    }

    const latestUserMessage = [...sanitized].reverse().find(message => message.role === 'user')?.content ?? '';
    const previousMessage = sanitized.at(-2);
    const intent = resolveChatIntent(latestUserMessage)
      ?? (previousMessage?.role === 'assistant' ? resolveAcceptedOffer(latestUserMessage, previousMessage.content) : null);

    if (intent?.kind === 'action') {
      const reply = finalizeAssistantReplyText(intent.reply);
      const trace: ChatTraceStep[] = [
        { kind: 'tool', label: formatChatActionTraceLabel(intent.action), status: 'ok' },
      ];
      return Response.json({
        reply,
        action: intent.action,
        signature: signAssistantMessage(reply, intent.action),
        trace,
      }, {
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    if (intent?.kind === 'project-info') {
      const reply = finalizeAssistantReplyText(intent.reply);
      const trace: ChatTraceStep[] = [
        { kind: 'facts', label: 'Matched project summary', status: 'ok' },
      ];
      return Response.json({
        reply,
        action: null,
        signature: signAssistantMessage(reply, null),
        trace,
      }, {
        headers: { 'Cache-Control': 'no-store' },
      });
    }

    const normalizedConversation = normalizeProviderConversation(sanitized);
    if (normalizedConversation.length === 0) {
      return Response.json({ error: 'At least one user message is required' }, { status: 400 });
    }

    const { primary, fallbacks } = getChatProviders(selectedModelId);
    // Small local models fill whatever budget they get, so cap output by the shape of the question.
    const localReplyTokenCap = isLocalModel ? REPLY_TOKEN_CAP[classifyReplyLength(latestUserMessage)] : undefined;
    const providers = getOrderedProviders(primary, fallbacks)
      .filter((provider) => !image || (provider.supportsImages && provider.imageInputOrder))
      .map((provider) => localReplyTokenCap === undefined ? provider : {
        ...provider,
        sampling: { ...provider.sampling, maxTokens: Math.min(provider.sampling.maxTokens ?? localReplyTokenCap, localReplyTokenCap) },
      });

    if (providers.length === 0) {
      console.error('No LLM providers are configured; returning local fallback reply.');
      return createFallbackResponse(latestUserMessage, 'no-providers-configured');
    }

    // Build system prompt as two parts so the stable identity/style/grounding
    // prefix is byte-identical across turns. This makes it the longest cacheable
    // prefix on Groq's automatic prompt caching, reducing TTFT on warm hits.
    // The conditional block (off-topic / UI / terminal / matrix overrides,
    // recent UI actions, retrieved facts) is emitted as a separate system
    // message, and only when non-empty.
    // The CPU-hosted local models resume only from a checkpoint llama.cpp takes at the latest user message,
    // so their system message stays fixed (rules + anchor facts) and the per-turn context comes after it:
    // inside the latest user message, or for LFM3 as a trailing system message it won't mistake for the visitor.
    // Tool-capable providers get the tool prompt and schema (~1k tokens) only on turns that could be a request;
    // llama.cpp's prompt cache keeps LFM3's tool and plain prefixes warm side by side. Qwen3.5 keeps the
    // always-on schema it was benchmarked with.
    const fixedSystemPrompt = isLocalModel;
    const lfm3Layout = Boolean(providers[0].lfm3Layout);
    const mightRequestAction = (isLocalModel && !lfm3Layout) || hasActionIntent(latestUserMessage);
    const offersTools = (provider: LLMProvider) => Boolean(provider.supportsTools) && mightRequestAction;
    const prompts = new Map<boolean, Promise<ProviderPrompt>>();
    const getPrompt = (siteTools: boolean): Promise<ProviderPrompt> => {
      let prompt = prompts.get(siteTools);
      if (!prompt) {
        prompt = buildDhruvSystemPromptParts(
          sanitized,
          fixedSystemPrompt
            ? { factLimit: 6, anchorsInStable: true, siteTools, localRules: lfm3Layout }
            : { factLimit: 8, siteTools },
        ).then(({ stable, conditional, factSummaries }) => ({
          system: [
            { role: 'system' as const, content: stable },
            ...(conditional && !fixedSystemPrompt ? [{ role: 'system' as const, content: conditional }] : []),
          ],
          conversation: fixedSystemPrompt && conditional && !lfm3Layout
            ? withTurnContext(normalizedConversation, conditional)
            : normalizedConversation,
          ...(lfm3Layout && conditional ? { trailingSystem: conditional } : {}),
          factSummaries,
        }));
        prompts.set(siteTools, prompt);
      }
      return prompt;
    };
    const initialPrompt = await getPrompt(offersTools(providers[0]));

    const generateReply = async (
      onDelta?: (text: string) => void,
      onTrace?: (step: ChatTraceStep) => void,
    ): Promise<ChatReplyPayload> => {
      const trace: ChatTraceStep[] = [];
      const pushTrace = (step: ChatTraceStep) => {
        trace.push(step);
        onTrace?.(step);
      };

      const factSummaries = initialPrompt.factSummaries ?? [];
      if (factSummaries.length > 0) {
        const titles = factSummaries.slice(0, 3).map((item) => item.title).join(', ');
        pushTrace({
          kind: 'facts',
          label: `Retrieved ${factSummaries.length} ${factSummaries.length === 1 ? 'fact' : 'facts'}`,
          ...(titles ? { detail: titles } : {}),
          status: 'ok',
        });
      }

      let result: ProviderCallResult | null = null;
      let usedProviderLabel: string | null = null;
      let usedFallbackProvider = false;
      let streamedText = '';
      const emitDelta = onDelta && ((text: string) => {
        streamedText += text;
        onDelta(text);
      });
      const providerErrors: string[] = [];
      const providerFailureCodes: ProviderFailureCode[] = [];

      const fallbackAttemptBudget = providers.length > 1
        ? Math.floor(LLM_PROVIDER_FALLBACK_RESERVE_MS / (providers.length - 1))
        : 0;

      providerLoop: for (let i = 0; i < providers.length; i += 1) {
        const provider = providers[i];
        let useTools = offersTools(provider);
        let terminalFailure: ProviderFailureCode | undefined;
        const fallbackReserveMs = fallbackAttemptBudget * (providers.length - i - 1);
        const providerBudgetDeadline = Date.now() + LLM_PROVIDER_TIMEOUT_MS;

        for (let attempt = 0; attempt < 2; attempt += 1) {
          const remainingProviderBudgetMs = providerBudgetDeadline - Date.now();
          const remainingRouteBudgetMs = routeDeadlineAt - Date.now() - fallbackReserveMs;
          const allowedAttemptMs = Math.max(0, Math.min(remainingProviderBudgetMs, remainingRouteBudgetMs));
          const attemptTimeoutMs = Math.min(
            attempt === 0 ? LLM_PROVIDER_TIMEOUT_MS : INVALID_PROVIDER_RESPONSE_RETRY_TIMEOUT_MS,
            allowedAttemptMs,
          );

          if (routeSignal.aborted) break providerLoop;
          if (attemptTimeoutMs <= 0 || (attempt === 1 && attemptTimeoutMs < MIN_INVALID_PROVIDER_RESPONSE_RETRY_MS)) break;

          try {
            const prompt = await getPrompt(useTools);
            const apiMessages = [
              ...prompt.system,
              ...toProviderMessages(prompt.conversation, image ?? undefined, provider.imageInputOrder),
              ...(prompt.trailingSystem ? [{ role: 'system' as const, content: prompt.trailingSystem }] : []),
            ];
            result = await callProvider(provider, apiMessages, routeSignal, attemptTimeoutMs, emitDelta, useTools);
            usedProviderLabel = provider.label;
            usedFallbackProvider = i > 0;
            break providerLoop;
          } catch (err) {
            const code = getProviderFailureCode(err, request.signal, routeDeadlineController.signal);
            terminalFailure = code;
            providerErrors.push(`${provider.label}: ${code}`);
            console.warn('LLM provider failed', {
              provider: provider.label.replace(/[\r\n]+/g, ' ').slice(0, 120),
              code,
              errorName: err instanceof Error ? err.name : 'UnknownError',
            });

            // Text the visitor has already seen stays the reply; swapping it for a canned or different reply reads as a rewrite.
            if (streamedText) {
              const reply = finalizeAssistantReplyText(streamedText);
              if (reply) {
                result = { reply, action: null, modelId: provider.modelId ?? 'legacy' };
                usedProviderLabel = provider.label;
                usedFallbackProvider = i > 0;
              }
              break providerLoop;
            }
            // A provider that rejects the tool schema still gets one plain attempt.
            if (useTools && isRequestRejection(err)) {
              useTools = false;
              continue;
            }
            if (code !== 'invalid-provider-response') break;
          }
        }
        if (terminalFailure) providerFailureCodes.push(terminalFailure);
      }

      if (!result) {
        console.error('All LLM providers failed; returning local fallback reply.', {
          attempted: providers.map(p => p.label),
          errors: providerErrors,
        });
        const reason = getFallbackReason(providerFailureCodes, request.signal, routeDeadlineController.signal);
        trace.push({
          kind: 'model',
          label: 'Offline fallback reply',
          detail: reason,
          status: 'fallback',
        });
        return createFallbackPayload(latestUserMessage, reason, trace);
      }

      if (usedProviderLabel) {
        trace.push({
          kind: 'model',
          label: usedFallbackProvider ? `Fallback: ${usedProviderLabel}` : `Model: ${usedProviderLabel}`,
          status: usedFallbackProvider ? 'fallback' : 'ok',
        });
      }
      if (result.action) {
        trace.push({
          kind: 'tool',
          label: formatChatActionTraceLabel(result.action),
          status: 'ok',
        });
      }

      return {
        reply: result.reply,
        action: result.action,
        signature: signAssistantMessage(result.reply, result.action),
        modelId: result.modelId,
        ...(trace.length > 0 ? { trace } : {}),
      };
    };

    if (body.stream === true) {
      streamOwnsDeadline = true;
      return createStreamingResponse(generateReply, streamCancelController, () => clearTimeout(routeDeadlineTimeout));
    }

    return createReplyResponse(await generateReply());
  } catch (err) {
    console.error('Chat API error:', err);
    return Response.json({ error: 'Internal server error' }, { status: 500 });
  } finally {
    if (!streamOwnsDeadline) clearTimeout(routeDeadlineTimeout);
  }
}

function createReplyResponse({ fallbackReason, ...payload }: ChatReplyPayload): Response {
  const headers: Record<string, string> = {
    'Cache-Control': 'no-store',
    'X-Chat-Fallback': payload.degraded ? 'localStatic' : (payload.modelId ?? 'legacy'),
  };
  if (fallbackReason) {
    headers['X-Chat-Fallback-Reason'] = fallbackReason;
  }
  return Response.json(payload, { headers });
}

function createStreamingResponse(
  generate: (
    onDelta: (text: string) => void,
    onTrace: (step: ChatTraceStep) => void,
  ) => Promise<ChatReplyPayload>,
  cancelController: AbortController,
  onSettled: () => void,
): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: ChatStreamEvent) => {
        if (!cancelController.signal.aborted) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };
      try {
        const payload = await generate(
          (text) => send({ type: 'delta', text }),
          (step) => send({ type: 'trace', step }),
        );
        send({ type: 'done', ...payload });
      } catch (error) {
        // The client treats a stream without `done` as a failed request.
        console.error('Chat stream error:', error);
      } finally {
        onSettled();
        if (!cancelController.signal.aborted) controller.close();
      }
    },
    cancel() {
      cancelController.abort('request-aborted');
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': `${CHAT_STREAM_CONTENT_TYPE}; charset=utf-8`,
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
    },
  });
}

/**
 * Call a single LLM provider and return the reply/action payload expected by
 * the client.
 */
async function callProvider(
  provider: LLMProvider,
  messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[],
  routeSignal: AbortSignal,
  timeoutMs: number,
  onDelta: ((text: string) => void) | undefined,
  useTools: boolean,
): Promise<ProviderCallResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort('provider-timeout'), timeoutMs);
  const signal = AbortSignal.any([routeSignal, controller.signal]);
  // NVIDIA always streams; the others stream only when the client asked for a streamed reply.
  const stream = provider.kind === 'nvidia' || onDelta !== undefined;
  const toolParams = useTools ? { tools: CHAT_TOOLS, tool_choice: 'auto' as const } : {};

  try {
    const providerMessages = provider.kind === 'groq'
      ? messages
      : provider.acceptsSystemMessages === false
        ? foldSystemMessagesIntoFirstUser(messages)
        : collapseLeadingSystemMessages(messages);
    const client = createProviderClient(provider);
    const reasoning = provider.sampling.reasoning?.[useTools ? 'tools' : 'plain'];
    // The hidden trace and its forced closing cue count against max_tokens too.
    const reasoningTokens = reasoning ? reasoning.tokens + 16 : 0;
    const params = {
      model: provider.model,
      messages: providerMessages,
      temperature: provider.sampling.temperature,
      ...(provider.sampling.topP !== undefined ? { top_p: provider.sampling.topP } : {}),
      ...(provider.sampling.maxCompletionTokens !== undefined ? { max_completion_tokens: provider.sampling.maxCompletionTokens } : {}),
      ...(provider.sampling.maxTokens !== undefined ? { max_tokens: provider.sampling.maxTokens + reasoningTokens } : {}),
      ...provider.sampling.extraBody,
      ...(reasoning ? { reasoning_budget_tokens: reasoning.tokens, reasoning_budget_message: reasoning.message } : {}),
      ...toolParams,
    };
    const completion: CompletionOutput = stream
      ? await readCompletionStream(
          await client.chat.completions.create(
            { ...params, stream: true } as OpenAI.Chat.Completions.ChatCompletionCreateParamsStreaming,
            { signal },
          ),
          signal,
          onDelta,
          provider.reasoningPreamble,
        )
      : readCompletionMessage(
          (await client.chat.completions.create(
            { ...params, stream: false } as OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming,
            { signal },
          )).choices?.[0]?.message,
        );

    const rawReply = stripThinkTags(completion.text);
    const action = useTools && completion.toolCalls.length > 0 ? toolCallsToAction(completion.toolCalls) : null;
    // Models often call a tool without any text; the action's own confirmation stands in.
    const reply = finalizeAssistantReplyText(rawReply)
      || (action ? finalizeAssistantReplyText(getActionFallbackReply(action) ?? '') : '');

    if (!reply) {
      throw new Error('Provider returned an empty or invalid reply');
    }

    if (isRawLogEnabled()) {
      console.log('[LLM RAW]', {
        provider: provider.label,
        model: provider.model,
        raw: rawReply,
        toolCalls: completion.toolCalls,
        clean: reply,
      });
    }

    return {
      reply,
      action,
      modelId: provider.modelId ?? 'legacy',
    };
  } catch (error) {
    if (controller.signal.aborted && !routeSignal.aborted) {
      throw new DOMException('Provider timed out', 'AbortError');
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

/** A 400/422 means the provider refused the request shape (for example the tool schema), not that it is down. */
function isRequestRejection(error: unknown): boolean {
  const status = typeof error === 'object' && error !== null ? (error as { status?: unknown }).status : undefined;
  return status === 400 || status === 422;
}

function getProviderFailureCode(
  error: unknown,
  requestSignal: AbortSignal,
  routeDeadlineSignal: AbortSignal,
): ProviderFailureCode {
  if (requestSignal.aborted) return 'request-aborted';
  if (routeDeadlineSignal.aborted) return 'server-deadline-exceeded';
  if (error instanceof Error && error.message === 'Provider returned an empty or invalid reply') {
    return 'invalid-provider-response';
  }
  if (error instanceof OpenAI.APIUserAbortError || (error instanceof Error && error.name === 'AbortError')) {
    return 'provider-timeout';
  }
  const status = typeof error === 'object' && error !== null ? (error as { status?: unknown }).status : undefined;
  if (status === 429 || status === 503) {
    return 'provider-busy';
  }
  return 'provider-error';
}

interface CompletionOutput {
  text: string;
  toolCalls: RawToolCall[];
}

interface ToolCallPart {
  index?: number;
  type?: string;
  function?: { name?: string | null; arguments?: string | null } | null;
}

function readCompletionMessage(
  message: { content?: unknown; tool_calls?: ToolCallPart[] | null } | undefined,
): CompletionOutput {
  return {
    text: getDeltaText(message?.content),
    toolCalls: (message?.tool_calls ?? []).map((call) => ({
      name: call.function?.name ?? '',
      arguments: call.function?.arguments ?? '',
    })),
  };
}

async function readCompletionStream(
  chunks: AsyncIterable<{ choices?: Array<{ delta?: { content?: unknown; tool_calls?: ToolCallPart[] | null } }> }>,
  signal: AbortSignal,
  onDelta?: (text: string) => void,
  reasoningPreamble = false,
): Promise<CompletionOutput> {
  let raw = '';
  let shown = '';
  const toolCalls: RawToolCall[] = [];
  for await (const chunk of chunks) {
    if (signal.aborted) throw new OpenAI.APIUserAbortError();
    const delta = chunk.choices?.[0]?.delta;
    // Tool calls arrive in fragments keyed by index: the name once, the JSON arguments in pieces.
    for (const part of delta?.tool_calls ?? []) {
      const call = (toolCalls[part.index ?? 0] ??= { name: '', arguments: '' });
      call.name += part.function?.name ?? '';
      call.arguments += part.function?.arguments ?? '';
    }
    raw += getDeltaText(delta?.content);
    if (!onDelta) continue;
    // Only forward text that extends what was already shown; the final `done` event corrects the rest.
    const preview = getStreamingPreview(raw, reasoningPreamble);
    if (preview.length > shown.length && preview.startsWith(shown)) {
      onDelta(preview.slice(shown.length));
      shown = preview;
    }
  }
  if (signal.aborted) throw new OpenAI.APIUserAbortError();
  return { text: raw, toolCalls: toolCalls.filter(Boolean) };
}

function getStreamingPreview(raw: string, reasoningPreamble: boolean): string {
  if (reasoningPreamble && !raw.toLowerCase().includes('</think>')) return '';
  return sanitizeAssistantReplyText(stripThinkTags(raw));
}

function getDeltaText(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }

  if (!Array.isArray(content)) {
    return '';
  }

  return content
    .filter(part => typeof part === 'object' && part !== null)
    .map(part => {
      if ('text' in part && typeof part.text === 'string') {
        return part.text;
      }

      return '';
    })
    .join('');
}

/**
 * Merge consecutive leading `system` messages into a single one (joined by
 * a blank line) and leave the rest of the conversation untouched. Required
 * for OpenAI-compatible providers that only accept one system message at
 * the start of the conversation.
 */
function collapseLeadingSystemMessages(
  messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[],
): OpenAI.Chat.Completions.ChatCompletionMessageParam[] {
  let splitIdx = 0;
  while (splitIdx < messages.length && messages[splitIdx].role === 'system') {
    splitIdx += 1;
  }
  if (splitIdx <= 1) return messages;

  const systemContent = messages
    .slice(0, splitIdx)
    .map(m => (typeof m.content === 'string' ? m.content : ''))
    .filter(Boolean)
    .join('\n\n');

  return [
    { role: 'system', content: systemContent },
    ...messages.slice(splitIdx),
  ];
}

function foldSystemMessagesIntoFirstUser(
  messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[],
): OpenAI.Chat.Completions.ChatCompletionMessageParam[] {
  const collapsed = collapseLeadingSystemMessages(messages);
  const systemMessage = collapsed[0];
  if (!systemMessage || systemMessage.role !== 'system' || typeof systemMessage.content !== 'string') {
    return collapsed;
  }

  const remaining = collapsed.slice(1);
  const firstUserIndex = remaining.findIndex((message) => message.role === 'user');
  if (firstUserIndex === -1) return remaining;

  const firstUser = remaining[firstUserIndex];
  if (typeof firstUser.content === 'string') {
    remaining[firstUserIndex] = {
      role: 'user',
      content: `${systemMessage.content}\n\n${firstUser.content}`,
    };
  } else if (Array.isArray(firstUser.content)) {
    const textParts = firstUser.content.filter(
      (part): part is OpenAI.Chat.Completions.ChatCompletionContentPartText => part.type === 'text',
    );
    const mediaParts = firstUser.content.filter((part) => part.type !== 'text');
    const userText = textParts.map(part => part.text).join('\n');
    remaining[firstUserIndex] = {
      role: 'user',
      content: [
        ...mediaParts,
        { type: 'text', text: `${systemMessage.content}\n\n${userText}` },
      ],
    } as OpenAI.Chat.Completions.ChatCompletionUserMessageParam;
  }

  return remaining;
}
