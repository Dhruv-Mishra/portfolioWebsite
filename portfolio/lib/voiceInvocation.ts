import { VALID_NAVIGATION_PATHS, type NavigationPath } from '@/lib/navigationPaths';
import { isProjectSlug } from '@/lib/projectSlugs';
import { EXPERIENCE_ENTRY_ID_SET } from '@/lib/experienceTimeline';
import { isValidLabNoteSlug } from '@/lib/labNotes';

export const VOICE_INVOCATION_SOURCES = [
  'home',
  'nav',
  'resume',
  'settings',
  'chat',
  'command',
  'tool',
  'generic',
] as const;

export type VoiceInvocationSource = (typeof VOICE_INVOCATION_SOURCES)[number];

export const VOICE_INVOCATION_TOPICS = [
  'projects',
  'about',
  'notes',
  'guestbook',
  'chat',
  'settings',
  'stickers',
  'home',
  'generic',
] as const;

export type VoiceInvocationTopic = (typeof VOICE_INVOCATION_TOPICS)[number];

export interface VoiceFocus {
  kind: 'project' | 'experience' | 'note';
  id: string;
}

const MAX_NOTE_SLUG_LENGTH = 80;

export function sanitizeVoiceFocus(value: unknown): VoiceFocus | undefined {
  const record = asRecord(value);
  if (!record) return undefined;
  const { kind, id } = record;
  if (typeof id !== 'string') return undefined;
  if (kind === 'project' && isProjectSlug(id)) {
    return { kind: 'project', id };
  }
  if (kind === 'experience' && EXPERIENCE_ENTRY_ID_SET.has(id)) {
    return { kind: 'experience', id };
  }
  if (kind === 'note' && id.length <= MAX_NOTE_SLUG_LENGTH && isValidLabNoteSlug(id)) {
    return { kind: 'note', id };
  }
  return undefined;
}

export interface VoiceInvocationContext {
  source?: VoiceInvocationSource;
  topic?: VoiceInvocationTopic;
  focus?: VoiceFocus;
}

export const VOICE_SOURCE_SET = new Set<string>(VOICE_INVOCATION_SOURCES);
export const VOICE_TOPIC_SET = new Set<string>(VOICE_INVOCATION_TOPICS);
const ROUTE_SET = new Set<string>(VALID_NAVIGATION_PATHS);

export function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

export function readAllowlisted(
  record: Record<string, unknown>,
  key: string,
  allowed: Set<string>,
): string | undefined {
  const value = record[key];
  return typeof value === 'string' && allowed.has(value) ? value : undefined;
}

export function normalizeRoute(path: string): NavigationPath | undefined {
  const trimmed = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
  return ROUTE_SET.has(trimmed) ? trimmed as NavigationPath : undefined;
}

export function topicFromPath(path: string | null | undefined): VoiceInvocationTopic {
  const route = path ? normalizeRoute(path) : undefined;
  if (route === '/') return 'home';
  if (route === '/projects') return 'projects';
  if (route === '/about') return 'about';
  if (route === '/notes' || path?.startsWith('/notes/')) return 'notes';
  if (route === '/guestbook') return 'guestbook';
  if (route === '/chat') return 'chat';
  if (route === '/settings') return 'settings';
  if (route === '/stickers') return 'stickers';
  return 'generic';
}

export function parseVoiceInvocationContext(raw: unknown): VoiceInvocationContext | undefined {
  const record = asRecord(raw);
  if (!record) return undefined;
  if ('nativeEvent' in record || 'currentTarget' in record) return undefined;
  const source = readAllowlisted(record, 'source', VOICE_SOURCE_SET) as VoiceInvocationSource | undefined;
  const topic = readAllowlisted(record, 'topic', VOICE_TOPIC_SET) as VoiceInvocationTopic | undefined;
  const focus = sanitizeVoiceFocus(record.focus);
  if (!source && !topic && !focus) return undefined;
  return {
    ...(source ? { source } : {}),
    ...(topic ? { topic } : {}),
    ...(focus ? { focus } : {}),
  };
}
