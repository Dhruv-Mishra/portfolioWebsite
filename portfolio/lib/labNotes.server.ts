// lib/labNotes.server.ts — Server-only loader for Engineering Notes (content/notes/*.md).
// Single source of truth powering /notes, /notes/[slug], and /notes.md.

import 'server-only';
import fs from 'node:fs';
import path from 'node:path';

import { parseFrontmatter } from '@/lib/factLoader';
import {
  isValidLabNoteSlug,
  parseNoteMarkdown,
  type LabNote,
} from '@/lib/labNotes';
import { SITE } from '@/lib/links';
import { isProjectSlug, type ProjectSlug } from '@/lib/projectCatalog';

const DEFAULT_NOTES_DIR = path.resolve(process.cwd(), 'content', 'notes');

let cachedDefaultNotes: readonly LabNote[] | null = null;

function readString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function readTags(value: unknown): readonly string[] {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value.map((tag) => String(tag).toLowerCase().trim()).filter(Boolean);
  }
  return [String(value).toLowerCase().trim()].filter(Boolean);
}

function readPriority(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function readProjectSlug(value: unknown): ProjectSlug | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return isProjectSlug(trimmed) ? trimmed : undefined;
}

function loadLabNotesFromDir(dir: string): readonly LabNote[] {
  const resolved = path.resolve(dir);
  if (!fs.existsSync(resolved)) {
    return [];
  }

  const entries = fs.readdirSync(resolved, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .sort((left, right) => left.name.localeCompare(right.name));

  const notes: LabNote[] = [];
  const seenSlugs = new Set<string>();

  for (const entry of entries) {
    const filePath = path.join(resolved, entry.name);
    const raw = fs.readFileSync(filePath, 'utf8');
    const { frontmatter, body } = parseFrontmatter(raw);

    const slug = readString(frontmatter.slug) || entry.name.replace(/\.md$/, '');
    if (!isValidLabNoteSlug(slug)) {
      throw new Error(`Invalid lab note slug "${slug}" in ${filePath}`);
    }
    if (seenSlugs.has(slug)) {
      throw new Error(`Duplicate lab note slug "${slug}" in ${filePath}`);
    }

    const title = readString(frontmatter.title);
    const summary = readString(frontmatter.summary);
    const date = readString(frontmatter.date);
    const readingTime = readString(frontmatter.readingTime);

    if (!title || !summary || !date || !readingTime) {
      throw new Error(
        `Lab note "${slug}" is missing required frontmatter (title, summary, date, readingTime): ${filePath}`,
      );
    }
    if (!body) {
      throw new Error(`Lab note "${slug}" has an empty body: ${filePath}`);
    }

    seenSlugs.add(slug);
    notes.push({
      slug,
      title,
      summary,
      date,
      readingTime,
      tags: readTags(frontmatter.tags),
      project: readProjectSlug(frontmatter.project),
      priority: readPriority(frontmatter.priority),
      body,
      blocks: parseNoteMarkdown(body),
    });
  }

  // Newest-first, then higher priority, then slug for deterministic order.
  return notes.sort(
    (left, right) =>
      right.date.localeCompare(left.date)
      || right.priority - left.priority
      || left.slug.localeCompare(right.slug),
  );
}

export function loadLabNotes(notesDir?: string): readonly LabNote[] {
  if (!notesDir) {
    if (!cachedDefaultNotes) {
      cachedDefaultNotes = loadLabNotesFromDir(DEFAULT_NOTES_DIR);
    }
    return cachedDefaultNotes;
  }
  return loadLabNotesFromDir(notesDir);
}

export function getLabNoteBySlug(slug: string, notesDir?: string): LabNote | null {
  if (!isValidLabNoteSlug(slug)) return null;
  return loadLabNotes(notesDir).find((note) => note.slug === slug) ?? null;
}

export function getLabNoteSlugs(notesDir?: string): readonly string[] {
  return loadLabNotes(notesDir).map((note) => note.slug);
}

export function buildNotesMarkdown(notesDir?: string): string {
  const notes = loadLabNotes(notesDir);
  const parts: string[] = [
    `# ${SITE.name} — Engineering Notes`,
    ``,
    `Source: ${SITE.url}/notes`,
    ``,
    `Concise technical teardowns from Dhruv Mishra's lab notebook covering voice AI, low-RAM Next.js hosting, and high-scale Azure backend systems.`,
    ``,
  ];

  for (const note of notes) {
    parts.push(
      `---`,
      ``,
      `## ${note.title}`,
      ``,
      `- URL: ${SITE.url}/notes/${note.slug}`,
      `- Date: ${note.date}`,
      `- Reading time: ${note.readingTime}`,
      `- Tags: ${note.tags.join(', ')}`,
      ...(note.project ? [`- Related project: ${SITE.url}/projects?project=${note.project}`] : []),
      ``,
      `> ${note.summary}`,
      ``,
      note.body.trim(),
      ``,
    );
  }

  return parts.join('\n');
}
