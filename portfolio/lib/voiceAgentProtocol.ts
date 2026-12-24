import type { SiteToolCall, SiteToolResult } from '@/lib/siteTools';

export type VoiceAgentPhase =
  | 'idle'
  | 'entering'
  | 'connecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'acting'
  | 'exiting'
  | 'error';

export type VoiceExitReason = 'user' | 'health' | 'error';

export interface VoiceSessionRequest {
  lowNetwork: boolean;
}

export interface VoiceSessionHandle {
  token: string;
  expiresAt: string;
  newSessionExpiresAt: string;
  setup: VoiceSessionSetup;
}

export interface VoiceSessionSetup {
  modelLabel: string;
  voiceLabel: string;
  inputSampleRate: number;
  outputSampleRate: number;
  greetOnConnect: boolean;
  lowNetwork: boolean;
  welcomeGreeting: string;
  welcomeHint: string;
  clientState?: string;
}

export function parseVoiceSessionRequest(raw: unknown): VoiceSessionRequest {
  const record = raw && typeof raw === 'object' && !Array.isArray(raw)
    ? raw as Record<string, unknown>
    : {};
  return {
    lowNetwork: record.lowNetwork === true,
  };
}

export interface VoiceHealthStatus {
  ok: boolean;
  configured: boolean;
  reason?: string;
}

export interface VoiceCallerEventMap {
  phase: VoiceAgentPhase;
  userTranscript: string;
  agentTranscript: string;
  audio: ArrayBuffer;
  interrupted: boolean;
  toolCall: SiteToolCall;
  toolCancellation: readonly string[];
  turnComplete: boolean;
  health: VoiceHealthStatus;
  error: string;
  ended: VoiceExitReason;
}

export type VoiceCallerListener<K extends keyof VoiceCallerEventMap> = (
  payload: VoiceCallerEventMap[K],
) => void;

export interface VoiceCaller {
  readonly id: string;
  connect(session: VoiceSessionHandle): Promise<void>;
  sendAudio(chunk: ArrayBuffer): void;
  sendText(text: string): void;
  sendToolResult(callId: string, result: SiteToolResult, name?: string): void;
  interrupt(): void;
  close(reason?: VoiceExitReason): void;
  endAudioStream?(): void;
  on<K extends keyof VoiceCallerEventMap>(event: K, listener: VoiceCallerListener<K>): () => void;
}

export const VOICE_WELCOME_HINT = 'Try “show me your projects”, or just ask.';

export const VOICE_EXIT_VEIL_VARIATIONS: readonly string[] = [
  'Catch you later.',
  'Heading back — say hi anytime.',
  'Closing the line. Talk soon.',
  'Back to the sketchbook.',
  'Hanging up — I\'ll be around.',
  'See you around.',
  'Call anytime.',
  'Back to the page. Catch you soon.',
];

export const VOICE_IDLE_CHECKIN_VARIATIONS: readonly string[] = [
  'Still there?',
  'Still with me?',
  'You still around?',
  'Hey, still there?',
  'Did I lose you?',
  'Still listening?',
];

export const VOICE_IDLE_HANGUP_VARIATIONS: readonly string[] = [
  'Hanging up for now — call anytime.',
  'I\'ll let you go. Call back whenever.',
  'Going quiet for now. Catch you later.',
  'Hanging up here — say hi anytime.',
  'Signing off for now.',
  'Closing the call — ring again anytime.',
];

export function pickCatalogItem<T>(items: readonly T[], random: () => number = Math.random): T {
  const index = Math.min(
    items.length - 1,
    Math.max(0, Math.floor(random() * items.length)),
  );
  return items[index];
}

export function pickVoiceExitVeil(random: () => number = Math.random): string {
  return pickCatalogItem(VOICE_EXIT_VEIL_VARIATIONS, random);
}

export function pickVoiceIdleCheckIn(random: () => number = Math.random): string {
  return pickCatalogItem(VOICE_IDLE_CHECKIN_VARIATIONS, random);
}

export function pickVoiceIdleHangup(random: () => number = Math.random): string {
  return pickCatalogItem(VOICE_IDLE_HANGUP_VARIATIONS, random);
}

export function buildVoiceExactSpeakCue(line: string): string {
  return `Speak this exact line to the visitor, then stop. Line: ${line}`;
}

export const VOICE_MIC_PERMISSION_PROMPT = "Allow mic access so I can hear you.";
export const VOICE_MIC_PERMISSION_TIMEOUT_LINE = "No mic access — hanging up for now. Call back anytime.";
export const VOICE_MIC_PERMISSION_WAIT_MS = 10_000;

export const DEFAULT_VOICE_SETUP: VoiceSessionSetup = {
  modelLabel: 'native-live',
  voiceLabel: 'male',
  inputSampleRate: 16_000,
  outputSampleRate: 24_000,
  greetOnConnect: true,
  lowNetwork: false,
  welcomeGreeting: "Hey, I'm listening.",
  welcomeHint: VOICE_WELCOME_HINT,
};

export const VOICE_LIVE_REALTIME_INPUT_CONFIG = {
  automaticActivityDetection: {
    disabled: false,
    startOfSpeechSensitivity: 'START_SENSITIVITY_HIGH',
    prefixPaddingMs: 200,
    endOfSpeechSensitivity: 'END_SENSITIVITY_HIGH',
    silenceDurationMs: 550,
  },
  activityHandling: 'START_OF_ACTIVITY_INTERRUPTS',
} as const;
