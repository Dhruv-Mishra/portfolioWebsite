import { SITE_TOOL_NAMES } from '@/lib/siteTools';

const LEGACY_TOOL_NAMES = [
  'navigate_internal',
  'open_known_link',
  'open_feedback_modal',
  'open_project_modal',
  'switch_theme',
] as const;

const TOOL_NAMES: readonly string[] = [...SITE_TOOL_NAMES, ...LEGACY_TOOL_NAMES];
const TOOL_NAMES_PATTERN = TOOL_NAMES.join('|');
/** A label followed by call syntax. The words alone are prose: replies about agents say "tool calls" all the time. */
const LABELLED_CALL_PATTERN = `(?:calling\\s+tools?|(?:tool|function)[\\s_]*calls?)\\s*[:=-]*\\s*(?:\\{|\\[\\s*\\{|\`\`\`|[a-z]+_[a-z_]+\\b|[a-z_]+\\(|(?:${TOOL_NAMES_PATTERN})\\b)`;
const LABELLED_CALL = new RegExp(LABELLED_CALL_PATTERN, 'i');

const TRAILING_TOOL_ARTIFACT_PATTERNS = [
  /\n*```(?:json)?\s*[\s\S]*?"(?:name|parameters|arguments|tool_calls?)"[\s\S]*?```\s*$/i,
  /\n*\{[\s\S]*?"(?:name|parameters|arguments|tool_calls?)"[\s\S]*\}\s*$/i,
  new RegExp(`\\n*${LABELLED_CALL_PATTERN}[\\s\\S]*$`, 'i'),
  /(?:^|\n)\s*(?:calling\s+tool|(?:tool|function)\s*call)\s*:?\s*$/i,
  new RegExp(`\\n*(?:${TOOL_NAMES_PATTERN})\\b[\\s\\S]*$`, 'i'),
  // A tool call the provider failed to parse arrives as raw template text.
  /\s*<\/?tool_call>[\s\S]*$/i,
  /\n*[A-Za-z_][A-Za-z0-9_]*\s*\(\s*\{[\s\S]*\}\s*\)\s*$/i,
] as const;

const INLINE_TRAILING_ARTIFACT_PATTERN = new RegExp(
  `\\s+(?:\\{\\s*"name"\\s*:|\`\`\`(?:json)?|${LABELLED_CALL_PATTERN}|(?:${TOOL_NAMES_PATTERN})\\b)`,
  'i',
);

function normalizeComparableText(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function normalizeSuggestionLine(line: string): string {
  return line
    .replace(/^\[ACTION\]\s*/i, '')
    .replace(/^[\d.\-*)\s]+/, '')
    .replace(/^[-*•]\s*/, '')
    .replace(/^['"]|['"]$/g, '')
    .trim();
}

export function looksLikeToolArtifact(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) {
    return false;
  }

  if (/^```(?:json)?/i.test(trimmed) && /"(?:name|parameters|arguments|tool_calls?)"/i.test(trimmed)) {
    return true;
  }

  if (/^[\[{]/.test(trimmed) && /"(?:name|parameters|arguments|tool_calls?)"/i.test(trimmed)) {
    return true;
  }

  if (LABELLED_CALL.test(trimmed)) {
    return true;
  }

  return TOOL_NAMES.some(toolName => trimmed.includes(toolName));
}

const STREAMING_HOLD_BACK_MARKERS = ['<think>', '</think>', '<tool_call>', '</tool_call>', '```'] as const;
const MAX_STREAMING_MARKER_LENGTH = Math.max(...STREAMING_HOLD_BACK_MARKERS.map(marker => marker.length));

/** Keep split tag/fence prefixes out of previews until they can be sanitized. */
export function holdBackTrailingPartialMarker(text: string): string {
  const tailStart = Math.max(0, text.length - MAX_STREAMING_MARKER_LENGTH);
  const tail = text.slice(tailStart).toLowerCase();
  for (let offset = 0; offset < tail.length; offset++) {
    if (STREAMING_HOLD_BACK_MARKERS.some(marker => marker.startsWith(tail.slice(offset)))) {
      return text.slice(0, tailStart + offset).trimEnd();
    }
  }
  return text;
}

export function sanitizeAssistantReplyText(text: string): string {
  let sanitized = text.trim();

  for (let index = 0; index < 4; index++) {
    const next = TRAILING_TOOL_ARTIFACT_PATTERNS.reduce(
      (current, pattern) => current.replace(pattern, '').trimEnd(),
      sanitized,
    ).trim();

    if (next === sanitized) {
      break;
    }

    sanitized = next;
  }

  const trailingArtifactIndex = sanitized.search(INLINE_TRAILING_ARTIFACT_PATTERN);
  if (trailingArtifactIndex !== -1) {
    sanitized = sanitized.slice(0, trailingArtifactIndex).trimEnd();
  }

  if (looksLikeToolArtifact(sanitized)) {
    return '';
  }

  return sanitized;
}

export function finalizeAssistantReplyText(text: string): string {
  const sanitized = sanitizeAssistantReplyText(text);
  if (!sanitized || sanitized.startsWith('~') || /[.!?…]$/.test(sanitized)) {
    return sanitized;
  }

  return `${sanitized}.`;
}

export function parseSuggestionResponse(
  rawText: string,
  context: { recentUserMessage?: string; recentAssistantMessage?: string } = {},
): string[] {
  const recentUser = normalizeComparableText(context.recentUserMessage ?? '');
  const recentAssistant = normalizeComparableText(context.recentAssistantMessage ?? '');
  const seen = new Set<string>();

  const suggestions = rawText
    .split('\n')
    .map(normalizeSuggestionLine)
    .filter(suggestion => suggestion.length >= 3 && suggestion.length <= 60)
    .filter(suggestion => !looksLikeToolArtifact(suggestion))
    .filter(suggestion => !/[{}\[\]`]/.test(suggestion))
    .filter(suggestion => {
      const words = suggestion.split(/\s+/).filter(Boolean);
      return words.length >= 2 && words.length <= 8;
    })
    .filter(suggestion => {
      const normalized = normalizeComparableText(suggestion);
      if (!normalized || normalized === recentUser || normalized === recentAssistant) {
        return false;
      }

      if (seen.has(normalized)) {
        return false;
      }

      seen.add(normalized);
      return true;
    })
    .slice(0, 2);

  return suggestions.length === 2 ? suggestions : [];
}