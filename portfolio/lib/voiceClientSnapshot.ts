import type { NavigationPath } from '@/lib/navigationPaths';
import { experienceTimelineEntries } from '@/lib/experienceTimeline';
import { PROJECT_ACTIONS } from '@/lib/projectCatalog';
import { isProjectSlug, type ProjectSlug } from '@/lib/projectSlugs';
import {
  MASTER_VOLUME_PERCENT_MAX,
  MASTER_VOLUME_PERCENT_MIN,
} from '@/lib/siteTools';
import { DEFAULT_VOICE_SETUP } from '@/lib/voiceAgentProtocol';
import {
  asRecord,
  normalizeRoute,
  readAllowlisted,
  sanitizeVoiceFocus,
  topicFromPath as baseTopicFromPath,
  VOICE_SOURCE_SET as SOURCE_SET,
  VOICE_TOPIC_SET as TOPIC_SET,
  type VoiceFocus,
  type VoiceInvocationSource,
  type VoiceInvocationTopic,
} from '@/lib/voiceInvocation';

export {
  VOICE_INVOCATION_SOURCES,
  VOICE_INVOCATION_TOPICS,
  parseVoiceInvocationContext,
  sanitizeVoiceFocus,
  type VoiceFocus,
  type VoiceInvocationSource,
  type VoiceInvocationTopic,
  type VoiceInvocationContext,
} from '@/lib/voiceInvocation';

const PROJECT_PATH_PREFIX = '/projects/';

export function readProjectSlugFromPath(path: string | null | undefined): ProjectSlug | undefined {
  if (!path) return undefined;
  const trimmed = path.length > 1 && path.endsWith('/') ? path.slice(0, -1) : path;
  if (!trimmed.startsWith(PROJECT_PATH_PREFIX)) return undefined;
  const slug = trimmed.slice(PROJECT_PATH_PREFIX.length);
  if (!slug || slug.includes('/')) return undefined;
  return isProjectSlug(slug) ? slug : undefined;
}

export function topicFromPath(path: string | null | undefined): VoiceInvocationTopic {
  if (readProjectSlugFromPath(path)) return 'projects';
  return baseTopicFromPath(path);
}

export interface VoiceClientSnapshot {
  route?: NavigationPath;
  theme?: 'light' | 'dark';
  disco?: boolean;
  muted?: boolean;
  volume?: number;
  source?: VoiceInvocationSource;
  topic?: VoiceInvocationTopic;
  openProject?: ProjectSlug;
  focus?: VoiceFocus;
}

const HINTS: Record<VoiceInvocationTopic, string> = {
  home: DEFAULT_VOICE_SETUP.welcomeHint,
  generic: DEFAULT_VOICE_SETUP.welcomeHint,
  chat: DEFAULT_VOICE_SETUP.welcomeHint,
  projects: 'Name a project to open it.',
  about: 'Ask about my work or resume.',
  guestbook: 'Dictate a note for the wall.',
  notes: 'Ask about an engineering note.',
  settings: 'Try saying dark mode.',
  stickers: 'Ask about the sticker album.',
};

export function parseVoiceClientSnapshot(raw: unknown): VoiceClientSnapshot | undefined {
  const record = asRecord(raw);
  if (!record) return undefined;

  const snapshot: VoiceClientSnapshot = {};
  const rawRoute = typeof record.route === 'string' ? record.route : undefined;
  const pathProject = readProjectSlugFromPath(rawRoute);
  const routeValue = pathProject ? '/projects' : (rawRoute ? normalizeRoute(rawRoute) : undefined);
  if (routeValue) snapshot.route = routeValue;
  if (record.theme === 'light' || record.theme === 'dark') snapshot.theme = record.theme;
  if (typeof record.disco === 'boolean') snapshot.disco = record.disco;
  if (typeof record.muted === 'boolean') snapshot.muted = record.muted;
  if (
    typeof record.volume === 'number'
    && Number.isInteger(record.volume)
    && record.volume >= MASTER_VOLUME_PERCENT_MIN
    && record.volume <= MASTER_VOLUME_PERCENT_MAX
  ) {
    snapshot.volume = record.volume;
  }
  const source = readAllowlisted(record, 'source', SOURCE_SET) as VoiceInvocationSource | undefined;
  const topic = readAllowlisted(record, 'topic', TOPIC_SET) as VoiceInvocationTopic | undefined;
  if (source) snapshot.source = source;
  if (topic) snapshot.topic = topic;
  const focus = sanitizeVoiceFocus(record.focus);
  if (focus) snapshot.focus = focus;
  if (pathProject) {
    snapshot.openProject = pathProject;
  } else if (
    routeValue === '/projects'
    && typeof record.openProject === 'string'
    && isProjectSlug(record.openProject)
  ) {
    snapshot.openProject = record.openProject;
  }

  return Object.keys(snapshot).length > 0 ? snapshot : undefined;
}

export function buildVoiceClientStateParagraph(snapshot: VoiceClientSnapshot): string {
  const parts = [
    snapshot.route ? `route ${snapshot.route}` : null,
    snapshot.theme ? `${snapshot.theme} theme` : null,
    snapshot.disco === true ? 'disco on' : snapshot.disco === false ? 'disco off' : null,
    snapshot.muted === true ? 'sound muted' : snapshot.muted === false ? 'sound on' : null,
    typeof snapshot.volume === 'number' ? `volume ${snapshot.volume}` : null,
    snapshot.openProject ? `open project ${snapshot.openProject}` : null,
    snapshot.focus ? `focused on ${snapshot.focus.kind} ${snapshot.focus.id}` : null,
    snapshot.topic ? `opened about ${snapshot.topic}` : null,
    snapshot.source ? `from ${snapshot.source}` : null,
  ].filter((part): part is string => Boolean(part));
  if (parts.length === 0) return '';
  return `Session context: ${parts.join('; ')}. Use this only to stay oriented; do not recap it unless asked.`;
}

const PROJECT_DISPLAY_NAMES = new Map<string, string>(
  PROJECT_ACTIONS.map((project) => [
    project.slug,
    project.label.replace(/^Show me (?:the )?/i, '').trim() || project.slug,
  ]),
);

const EXPERIENCE_DISPLAY_NAMES = new Map<string, string>(
  experienceTimelineEntries.map((entry) => [entry.id, entry.organization]),
);

export function pickContextualVoiceWelcome(topic?: VoiceInvocationTopic, focus?: VoiceFocus) {
  if (focus?.kind === 'project') {
    const name = PROJECT_DISPLAY_NAMES.get(focus.id) ?? focus.id;
    return { greeting: `Curious about ${name}?`, hint: 'Say play, pause, mute or unmute the preview.' };
  }
  if (focus?.kind === 'experience') {
    const org = EXPERIENCE_DISPLAY_NAMES.get(focus.id);
    return { greeting: org ? `My time at ${org}?` : 'Curious about that role?', hint: HINTS.about };
  }
  if (focus?.kind === 'note') return { greeting: 'Curious about this note?', hint: HINTS.notes };
  return {
    greeting: DEFAULT_VOICE_SETUP.welcomeGreeting,
    hint: HINTS[topic ?? 'generic'],
  };
}
