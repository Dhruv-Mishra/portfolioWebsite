// lib/labNotes.ts — Pure types, slug validation, and safe markdown block parser
// for Engineering Notes (content/notes/*.md). Safe to import anywhere; zero HTML injection.

import type { ProjectSlug } from './projectCatalog.ts';

export type LabNoteInlineSegment =
  | { type: 'text'; text: string }
  | { type: 'bold'; text: string }
  | { type: 'code'; text: string }
  | { type: 'link'; label: string; href: string };

export type LabNoteBlock =
  | { type: 'heading'; level: 2 | 3; id: string; text: string }
  | { type: 'paragraph'; segments: readonly LabNoteInlineSegment[] }
  | { type: 'list'; ordered: boolean; items: readonly (readonly LabNoteInlineSegment[])[] }
  | { type: 'code'; language: string; code: string }
  | { type: 'callout'; segments: readonly LabNoteInlineSegment[] };

export interface LabNoteMeta {
  slug: string;
  title: string;
  summary: string;
  date: string;
  readingTime: string;
  tags: readonly string[];
  project?: ProjectSlug;
  priority: number;
}

export interface LabNote extends LabNoteMeta {
  body: string;
  blocks: readonly LabNoteBlock[];
}

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isValidLabNoteSlug(slug: string): boolean {
  return SLUG_RE.test(slug);
}

/**
 * Strict URL allowlist for markdown links in lab notes.
 * Rejects javascript:, data:, vbscript:, protocol-relative //, and control characters.
 */
export function isSafeNoteHref(rawHref: string): boolean {
  const trimmed = rawHref.trim();
  if (!trimmed) return false;
  // Strip ASCII control chars check
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return false;

  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//');
  }
  if (trimmed.startsWith('#')) {
    return trimmed.length > 1;
  }

  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' || parsed.protocol === 'mailto:';
  } catch {
    return false;
  }
}

function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'section';
}

const INLINE_TOKEN_RE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\[([^\]\n]+)\]\(((?:\([^)\n]*\)|[^)\n])+)\))/g;

/**
 * Parses inline markdown (`code`, **bold**, and [label](href)) into typed segments.
 * Unsafe link targets degrade safely to plain text so no dangerous href ever renders.
 */
export function parseInlineSegments(input: string): LabNoteInlineSegment[] {
  const segments: LabNoteInlineSegment[] = [];
  let cursor = 0;

  INLINE_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = INLINE_TOKEN_RE.exec(input)) !== null) {
    if (match.index > cursor) {
      segments.push({ type: 'text', text: input.slice(cursor, match.index) });
    }

    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      segments.push({ type: 'code', text: token.slice(1, -1) });
    } else if (token.startsWith('**') && token.endsWith('**')) {
      segments.push({ type: 'bold', text: token.slice(2, -2) });
    } else if (match[2] !== undefined && match[3] !== undefined) {
      const label = match[2];
      const href = match[3].trim();
      if (isSafeNoteHref(href)) {
        segments.push({ type: 'link', label, href });
      } else {
        segments.push({ type: 'text', text: label });
      }
    }

    cursor = match.index + token.length;
  }

  if (cursor < input.length) {
    segments.push({ type: 'text', text: input.slice(cursor) });
  }

  return segments.length > 0 ? segments : [{ type: 'text', text: '' }];
}

/**
 * Parses a constrained markdown subset into typed blocks:
 * headings (## / ###), fenced code blocks, callouts (> ...), lists (- / * / 1.), and paragraphs.
 */
export function parseNoteMarkdown(body: string): LabNoteBlock[] {
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const blocks: LabNoteBlock[] = [];
  const headingIds = new Set<string>();
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block
    if (trimmed.startsWith('```')) {
      const language = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // skip closing fence
      blocks.push({ type: 'code', language, code: codeLines.join('\n') });
      continue;
    }

    // Headings (## and ###)
    const headingMatch = /^(#{2,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length as 2 | 3;
      const text = headingMatch[2].trim();
      const base = slugifyHeading(text);
      let id = base;
      for (let suffix = 2; headingIds.has(id); suffix++) id = `${base}-${suffix}`;
      headingIds.add(id);
      blocks.push({ type: 'heading', level, id, text });
      i += 1;
      continue;
    }

    // Callout (> ...)
    if (trimmed.startsWith('>')) {
      const calloutLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        calloutLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i += 1;
      }
      blocks.push({
        type: 'callout',
        segments: parseInlineSegments(calloutLines.join(' ').trim()),
      });
      continue;
    }

    // Unordered or ordered list
    const isUnordered = /^[-*]\s+/.test(trimmed);
    const isOrdered = /^\d+\.\s+/.test(trimmed);
    if (isUnordered || isOrdered) {
      const items: LabNoteInlineSegment[][] = [];
      const itemPattern = isOrdered ? /^\d+\.\s+(.+)$/ : /^[-*]\s+(.+)$/;
      while (i < lines.length) {
        const candidate = lines[i].trim();
        const match = itemPattern.exec(candidate);
        if (!match) break;
        items.push(parseInlineSegments(match[1].trim()));
        i += 1;
      }
      blocks.push({ type: 'list', ordered: isOrdered, items });
      continue;
    }

    // Paragraph: collect contiguous plain lines until blank or block starter
    const paraLines: string[] = [];
    while (i < lines.length) {
      const candidate = lines[i].trim();
      if (
        !candidate
        || candidate.startsWith('```')
        || /^#{2,3}\s+/.test(candidate)
        || candidate.startsWith('>')
        || /^[-*]\s+/.test(candidate)
        || /^\d+\.\s+/.test(candidate)
      ) {
        break;
      }
      paraLines.push(candidate);
      i += 1;
    }
    blocks.push({
      type: 'paragraph',
      segments: parseInlineSegments(paraLines.join(' ')),
    });
  }

  return blocks;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

export function formatLabNoteDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const month = SHORT_MONTHS[monthIdx];
  if (!month || day < 1 || day > 31) return isoDate;
  return `${month} ${day}, ${year}`;
}
