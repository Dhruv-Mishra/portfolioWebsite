import { parseSiteToolCall } from '@/lib/siteToolValidation';
import type { SiteToolResult } from '@/lib/siteTools';
import {
  VOICE_AGENT_INPUT_RATE,
  VOICE_LIVE_CONFIG,
  VOICE_LIVE_WS_PATH,
} from '@/lib/voiceAgentConfig';
import { buildVoiceSystemInstruction } from '@/lib/voiceAgentPrompt';
import { VOICE_LIVE_TOOL_DECLARATIONS } from '@/lib/siteToolDeclarations';
import {
  buildVoiceExactSpeakCue,
  DEFAULT_VOICE_SETUP,
  VOICE_LIVE_REALTIME_INPUT_CONFIG,
  type VoiceCaller,
  type VoiceCallerEventMap,
  type VoiceCallerListener,
  type VoiceExitReason,
  type VoiceSessionHandle,
} from '@/lib/voiceAgentProtocol';

const OPEN_TIMEOUT_MS = 12_000;
const SETUP_TIMEOUT_MS = 8_000;
const PENDING_TEXT_MAX = 32;
const AUDIO_BACKPRESSURE_BYTES = 256 * 1024;
const SAFE_CONNECTION_ERROR = 'Voice connection failed.';
const SAFE_CONNECTION_TIMEOUT = 'Voice connection timed out.';

type ListenerMap = {
  [K in keyof VoiceCallerEventMap]: Set<VoiceCallerListener<K>>;
};

function createListenerMap(): ListenerMap {
  return {
    phase: new Set(),
    userTranscript: new Set(),
    agentTranscript: new Set(),
    audio: new Set(),
    interrupted: new Set(),
    toolCall: new Set(),
    toolCancellation: new Set(),
    turnComplete: new Set(),
    health: new Set(),
    error: new Set(),
    ended: new Set(),
  };
}

function decodeBase64(value: string): ArrayBuffer {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes.buffer;
}

function isOpen(socket: WebSocket | null): socket is WebSocket {
  return socket !== null && socket.readyState === WebSocket.OPEN;
}

function hasProviderError(payload: Record<string, unknown>): boolean {
  return 'error' in payload && payload.error != null;
}

export class GeminiLiveCaller implements VoiceCaller {
  readonly id = 'gemini-live';

  private socket: WebSocket | null = null;
  private generation = 0;
  private closed = false;
  private ready = false;
  private sessionStartCue = '';
  private draining = false;
  private pendingTexts: string[] = [];
  private toolNames = new Map<string, string>();
  private listeners = createListenerMap();
  private healthEmitted = false;
  private openTimer: ReturnType<typeof setTimeout> | null = null;
  private setupTimer: ReturnType<typeof setTimeout> | null = null;

  on<K extends keyof VoiceCallerEventMap>(event: K, listener: VoiceCallerListener<K>): () => void {
    this.listeners[event].add(listener);
    return () => {
      this.listeners[event].delete(listener);
    };
  }

  private emit<K extends keyof VoiceCallerEventMap>(event: K, payload: VoiceCallerEventMap[K]): void {
    for (const listener of this.listeners[event]) {
      listener(payload);
    }
  }

  private emitHealthOnce(reason: string): void {
    if (this.healthEmitted) return;
    this.healthEmitted = true;
    this.emit('health', { ok: false, configured: true, reason });
  }

  private isCurrent(socket: WebSocket, epoch: number): boolean {
    return this.socket === socket && this.generation === epoch;
  }

  private clearTimers(): void {
    if (this.openTimer !== null) {
      clearTimeout(this.openTimer);
      this.openTimer = null;
    }
    if (this.setupTimer !== null) {
      clearTimeout(this.setupTimer);
      this.setupTimer = null;
    }
  }

  private closeSocket(): void {
    const socket = this.socket;
    this.socket = null;
    this.ready = false;
    this.clearTimers();
    if (!socket) return;
    if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
      socket.close();
    }
  }

  connect(session: VoiceSessionHandle): Promise<void> {
    this.sessionStartCue = session.setup.greetOnConnect
      ? buildVoiceExactSpeakCue(session.setup.welcomeGreeting || DEFAULT_VOICE_SETUP.welcomeGreeting)
      : '';
    this.pendingTexts = [];
    this.toolNames.clear();
    return this.open(session);
  }

  private async open(session: VoiceSessionHandle, handle?: string): Promise<void> {
    const previous = this.socket;
    this.generation += 1;
    const epoch = this.generation;
    this.socket = null;
    this.ready = false;
    this.closed = false;
    this.healthEmitted = false;
    this.draining = false;
    this.clearTimers();
    if (previous && (previous.readyState === WebSocket.OPEN || previous.readyState === WebSocket.CONNECTING)) {
      previous.close();
    }
    this.emit('phase', 'connecting');

    const url = `${VOICE_LIVE_WS_PATH}?access_token=${encodeURIComponent(session.token)}`;
    const socket = new WebSocket(url);
    this.socket = socket;

    try {
      await new Promise<void>((resolve, reject) => {
        let settled = false;

        const settle = (action: () => void) => {
          if (settled || this.generation !== epoch) return;
          settled = true;
          this.clearTimers();
          action();
        };

        const fail = (message: string) => {
          settle(() => reject(new Error(message)));
        };

        this.openTimer = setTimeout(() => {
          fail(SAFE_CONNECTION_TIMEOUT);
        }, OPEN_TIMEOUT_MS);

        socket.addEventListener('open', () => {
          if (!this.isCurrent(socket, epoch) || settled) return;
          if (this.openTimer !== null) {
            clearTimeout(this.openTimer);
            this.openTimer = null;
          }
          this.setupTimer = setTimeout(() => {
            fail(SAFE_CONNECTION_TIMEOUT);
          }, SETUP_TIMEOUT_MS);

          socket.send(JSON.stringify({
            setup: {
              ...VOICE_LIVE_CONFIG,
              sessionResumption: { handle },
              systemInstruction: {
                parts: [{ text: buildVoiceSystemInstruction(session.setup.clientState) }],
              },
              tools: [{ functionDeclarations: VOICE_LIVE_TOOL_DECLARATIONS }],
              contextWindowCompression: {
                triggerTokens: '12000',
                slidingWindow: { targetTokens: '6000' },
              },
              realtimeInputConfig: VOICE_LIVE_REALTIME_INPUT_CONFIG,
              inputAudioTranscription: session.setup.lowNetwork ? undefined : {},
              outputAudioTranscription: session.setup.lowNetwork ? undefined : {},
            },
          }));
        });

        socket.addEventListener('error', () => {
          if (!this.isCurrent(socket, epoch)) return;
          if (!settled) {
            fail(SAFE_CONNECTION_ERROR);
            return;
          }
          if (this.closed) return;
          this.emit('error', SAFE_CONNECTION_ERROR);
          this.emitHealthOnce('Voice connection interrupted.');
        });

        socket.addEventListener('close', () => {
          if (this.generation !== epoch) return;
          this.ready = false;
          if (this.socket === socket) this.socket = null;
          if (!settled) {
            fail(SAFE_CONNECTION_ERROR);
            return;
          }
          if (!this.closed) {
            this.closed = true;
            this.emitHealthOnce('Voice connection closed.');
            this.emit('ended', 'health');
          }
        });

        socket.addEventListener('message', event => {
          if (!this.isCurrent(socket, epoch)) return;
          void this.handleMessage(event.data, {
            epoch,
            socket,
            session,
            onReady: () => settle(() => resolve()),
            onError: () => fail(SAFE_CONNECTION_ERROR),
          });
        });
      });
    } catch (error) {
      if (this.generation === epoch) {
        this.closed = true;
        this.closeSocket();
      }
      throw error;
    }
  }

  sendAudio(chunk: ArrayBuffer): void {
    const socket = this.socket;
    if (!this.ready || !isOpen(socket)) return;
    if (socket.bufferedAmount > AUDIO_BACKPRESSURE_BYTES) return;
    const bytes = new Uint8Array(chunk);
    let binary = '';
    const chunkSize = 1024;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    socket.send(JSON.stringify({
      realtimeInput: {
        audio: {
          data: btoa(binary),
          mimeType: `audio/pcm;rate=${VOICE_AGENT_INPUT_RATE}`,
        },
      },
    }));
  }

  sendText(text: string): void {
    const socket = this.socket;
    if (!this.ready || !isOpen(socket)) {
      if (!this.closed) {
        if (this.pendingTexts.length >= PENDING_TEXT_MAX) this.pendingTexts.shift();
        this.pendingTexts.push(text);
      }
      return;
    }
    socket.send(JSON.stringify({
      realtimeInput: { text },
    }));
  }

  endAudioStream(): void {
    const socket = this.socket;
    if (!this.ready || !isOpen(socket)) return;
    socket.send(JSON.stringify({
      realtimeInput: { audioStreamEnd: true },
    }));
  }

  private flushPendingTexts(): void {
    if (this.pendingTexts.length === 0) return;
    const queued = this.pendingTexts;
    this.pendingTexts = [];
    for (const text of queued) this.sendText(text);
  }

  sendToolResult(callId: string, result: SiteToolResult, name?: string): void {
    const toolName = name ?? this.toolNames.get(callId);
    if (!toolName) return;
    this.sendFunctionResponse(callId, toolName, result);
  }

  interrupt(): void {
    this.emit('interrupted', true);
    this.emit('phase', 'listening');
  }

  close(reason: VoiceExitReason = 'user'): void {
    if (this.closed) {
      this.closeSocket();
      return;
    }
    this.closed = true;
    this.closeSocket();
    this.emit('ended', reason);
  }

  private sendFunctionResponse(callId: string, name: string, result: SiteToolResult): void {
    const socket = this.socket;
    if (!this.ready || !isOpen(socket)) return;
    const data = result.data ?? {};
    const emptyFacts = result.ok && 'facts' in data && typeof data.facts === 'string' && !data.facts.trim();
    const status = !result.ok ? 'error' : emptyFacts ? 'no_results' : 'ok';
    const message = result.spokenText.trim();
    const response: Record<string, unknown> = {
      status,
      retryable: false,
      ...(message ? { message } : {}),
      ...(result.errorCode ? { errorCode: result.errorCode } : {}),
      ...data,
    };
    socket.send(JSON.stringify({
      toolResponse: {
        functionResponses: [{
          id: callId,
          name,
          response,
        }],
      },
    }));
    this.toolNames.delete(callId);
  }

  private async handleMessage(
    raw: unknown,
    context?: {
      epoch: number;
      socket: WebSocket;
      session: VoiceSessionHandle;
      onReady?: () => void;
      onError?: () => void;
    },
  ): Promise<void> {
    if (context && !this.isCurrent(context.socket, context.epoch)) return;

    const text = typeof raw === 'string' ? raw : await (raw as Blob).text();
    if (context && !this.isCurrent(context.socket, context.epoch)) return;

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return;
    }

    if (hasProviderError(payload)) {
      this.emit('error', SAFE_CONNECTION_ERROR);
      if (this.ready) this.emitHealthOnce('Voice connection interrupted.');
      context?.onError?.();
      return;
    }

    if (payload.setupComplete) {
      this.ready = true;
      this.emit('phase', 'listening');
      this.flushPendingTexts();
      if (this.sessionStartCue) {
        this.sendText(this.sessionStartCue);
        this.sessionStartCue = '';
      }
      context?.onReady?.();
      return;
    }

    if (!this.ready) return;

    if (payload.goAway) this.draining = true;
    const update = payload.sessionResumptionUpdate as { resumable?: boolean; newHandle?: string } | undefined;

    const serverContent = payload.serverContent as Record<string, unknown> | undefined;
    if (serverContent?.interrupted) {
      this.interrupt();
    }

    const input = serverContent?.inputTranscription as { text?: string } | undefined;
    if (input?.text) {
      this.emit('userTranscript', input.text);
    }

    const output = serverContent?.outputTranscription as { text?: string } | undefined;
    if (output?.text) {
      this.emit('agentTranscript', output.text);
      this.emit('phase', 'speaking');
    }

    const modelTurn = serverContent?.modelTurn as { parts?: Array<Record<string, unknown>> } | undefined;
    for (const part of modelTurn?.parts ?? []) {
      const inline = part.inlineData as { data?: string } | undefined;
      if (inline?.data) {
        this.emit('audio', decodeBase64(inline.data));
        this.emit('phase', 'speaking');
      }
    }

    const cancelled = payload.toolCallCancellation as { ids?: unknown } | undefined;
    if (Array.isArray(cancelled?.ids) && cancelled.ids.length > 0) {
      const ids = cancelled.ids.filter((id): id is string => typeof id === 'string');
      for (const id of ids) this.toolNames.delete(id);
      if (ids.length > 0) {
        this.emit('toolCancellation', ids);
        this.emit('interrupted', true);
      }
    }

    const toolCall = payload.toolCall as { functionCalls?: Array<Record<string, unknown>> } | undefined;
    for (const call of toolCall?.functionCalls ?? []) {
      const callId = typeof call.id === 'string' ? call.id : '';
      const callName = typeof call.name === 'string' ? call.name : '';

      const parsed = parseSiteToolCall({
        id: call.id,
        name: call.name,
        args: call.args ?? {},
      });
      if (parsed) {
        this.toolNames.set(parsed.id, parsed.name);
        this.emit('phase', 'acting');
        this.emit('toolCall', parsed);
      } else if (callId && callName) {
        this.sendFunctionResponse(callId, callName, {
          ok: false,
          spokenText: 'That action is not available.',
          errorCode: 'invalid-tool',
        });
      }
    }

    if (serverContent?.turnComplete) {
      this.emit('turnComplete', true);
      this.emit('phase', 'listening');
    }

    // A drain can arrive during generation. Only switch sockets at a provider-confirmed checkpoint.
    if (this.draining && update?.resumable && update.newHandle && !this.toolNames.size && context && !this.closed
        && Date.parse(context.session.expiresAt) > Date.now() + OPEN_TIMEOUT_MS + SETUP_TIMEOUT_MS) {
      const epoch = this.generation + 1;
      void this.open(context.session, update.newHandle).catch(() => {
        if (this.generation === epoch) this.emitHealthOnce(SAFE_CONNECTION_ERROR);
      });
    }
  }
}

export function createGeminiLiveCaller(): VoiceCaller {
  return new GeminiLiveCaller();
}
