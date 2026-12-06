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

export const VOICE_WELCOME_HINT = 'Say open projects, or ask me anything.';

export const VOICE_SUGGESTION_VARIATIONS: readonly string[] = [
  'Say open projects to browse what I have built.',
  'Want to see the projects page? Just say open projects.',
  'Curious about my work? Ask me to pull up projects.',
  'There is a hidden easter egg in the terminal — try typing hint.',
  'Type hint in the terminal if you want to chase an easter egg.',
  'Say open the resume for the quick version.',
  'Ask for the resume if you want the one-pager.',
  'Want the backstory? Say take me to about.',
  'Say open the guestbook if you want to leave a note.',
  'Want to sign the wall? Say open the guestbook.',
  'Say open Cropio to check out my AI portrait cropper.',
  'Spotted a bug? Say open feedback.',
  'Say dark mode if you want to dim the lights.',
  'Want a darker look? Just ask for dark mode.',
  'Say disco mode if you want lights and music.',
];

export type VoiceWelcomeVariation = { greeting: string; hint: string };

export const VOICE_WELCOME_VARIATIONS: readonly VoiceWelcomeVariation[] = [
  { greeting: 'Hey, welcome to Dhruv\'s portfolio.', hint: VOICE_SUGGESTION_VARIATIONS[0] },
  { greeting: 'Hey there — welcome to Dhruv\'s site!', hint: VOICE_SUGGESTION_VARIATIONS[1] },
  { greeting: 'Welcome to Dhruv\'s sketchbook.', hint: VOICE_SUGGESTION_VARIATIONS[3] },
  { greeting: 'Hey, glad you dropped by Dhruv\'s site.', hint: VOICE_SUGGESTION_VARIATIONS[5] },
  { greeting: 'Welcome into Dhruv\'s portfolio.', hint: VOICE_SUGGESTION_VARIATIONS[7] },
  { greeting: 'Good to have you in Dhruv\'s sketchbook.', hint: VOICE_SUGGESTION_VARIATIONS[8] },
  { greeting: 'Hey from Dhruv\'s portfolio.', hint: VOICE_SUGGESTION_VARIATIONS[10] },
  { greeting: 'Hey, you made it to Dhruv\'s site.', hint: VOICE_SUGGESTION_VARIATIONS[11] },
  { greeting: 'Glad you stopped by Dhruv\'s site.', hint: VOICE_SUGGESTION_VARIATIONS[12] },
  { greeting: 'Pull up a chair in Dhruv\'s portfolio.', hint: VOICE_SUGGESTION_VARIATIONS[4] },
  { greeting: 'Hi, welcome to Dhruv Mishra\'s site.', hint: VOICE_SUGGESTION_VARIATIONS[2] },
  { greeting: 'Make yourself at home on Dhruv\'s site.', hint: VOICE_SUGGESTION_VARIATIONS[9] },
  { greeting: 'Have a look around Dhruv\'s sketchbook.', hint: VOICE_SUGGESTION_VARIATIONS[6] },
  { greeting: 'Hey there, welcome to Dhruv\'s portfolio.', hint: VOICE_SUGGESTION_VARIATIONS[14] },
];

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

export function pickVoiceWelcome(random: () => number = Math.random): VoiceWelcomeVariation {
  return pickCatalogItem(VOICE_WELCOME_VARIATIONS, random);
}

export function pickVoiceSuggestion(random: () => number = Math.random): string {
  return pickCatalogItem(VOICE_SUGGESTION_VARIATIONS, random);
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

export function buildVoiceSessionStartCue(
  setup: Pick<VoiceSessionSetup, 'welcomeGreeting' | 'welcomeHint'>,
): string {
  return `Speak this exact welcome to the visitor, then stop. Do not replace it. Welcome: ${setup.welcomeGreeting} ${setup.welcomeHint}`;
}

export function buildVoiceExactSpeakCue(line: string): string {
  return `Speak this exact line to the visitor, then stop. Do not replace it. Line: ${line}`;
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
  welcomeGreeting: VOICE_WELCOME_VARIATIONS[0].greeting,
  welcomeHint: VOICE_WELCOME_VARIATIONS[0].hint,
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
