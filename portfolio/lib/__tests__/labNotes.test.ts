import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getActionFallbackReply } from '@/lib/actions';
import { loadFacts } from '@/lib/factLoader';
import {
  formatLabNoteDate,
  isSafeNoteHref,
  parseInlineSegments,
  parseNoteMarkdown,
} from '@/lib/labNotes';
import {
  buildNotesMarkdown,
  getLabNoteBySlug,
  getLabNoteSlugs,
  loadLabNotes,
} from '@/lib/labNotes.server';
import { buildLlmsFullTxt, buildLlmsTxt } from '@/lib/llmContent.server';
import { VALID_NAVIGATION_PATHS } from '@/lib/navigationPaths';
import { topicFromPath } from '@/lib/voiceInvocation';

describe('labNotes safe markdown parser', () => {
  it('keeps section links distinct across repeated headings and literal numbered titles', () => {
    const blocks = parseNoteMarkdown('## Results\n### Results 2\n## Results!\n## Results');
    expect(blocks.filter(block => block.type === 'heading').map(block => block.id))
      .toEqual(['results', 'results-2', 'results-3', 'results-4']);
  });

  it('parses headings, paragraphs, inline formatting, lists, code blocks, and callouts', () => {
    const md = [
      '## Architecture',
      '',
      'Use `AudioWorklet` with **full-duplex** PCM and [safe link](/projects).',
      '',
      '- First **item**',
      '- Second `item`',
      '',
      '1. Step one',
      '2. Step two',
      '',
      '```nginx',
      'proxy_cache_key "$http_rsc";',
      '```',
      '',
      '> Key takeaway with [external](https://whoisdhruv.com).',
    ].join('\n');

    const blocks = parseNoteMarkdown(md);
    expect(blocks.map((b) => b.type)).toEqual([
      'heading',
      'paragraph',
      'list',
      'list',
      'code',
      'callout',
    ]);

    expect(blocks[0]).toEqual({
      type: 'heading',
      level: 2,
      id: 'architecture',
      text: 'Architecture',
    });

    expect(blocks[1]).toEqual({
      type: 'paragraph',
      segments: [
        { type: 'text', text: 'Use ' },
        { type: 'code', text: 'AudioWorklet' },
        { type: 'text', text: ' with ' },
        { type: 'bold', text: 'full-duplex' },
        { type: 'text', text: ' PCM and ' },
        { type: 'link', label: 'safe link', href: '/projects' },
        { type: 'text', text: '.' },
      ],
    });

    expect(blocks[2]).toMatchObject({ type: 'list', ordered: false });
    expect(blocks[3]).toMatchObject({ type: 'list', ordered: true });
    expect(blocks[4]).toEqual({
      type: 'code',
      language: 'nginx',
      code: 'proxy_cache_key "$http_rsc";',
    });
    expect(blocks[5]).toEqual({
      type: 'callout',
      segments: [
        { type: 'text', text: 'Key takeaway with ' },
        { type: 'link', label: 'external', href: 'https://whoisdhruv.com' },
        { type: 'text', text: '.' },
      ],
    });
  });

  it('rejects javascript:, data:, vbscript:, and protocol-relative links', () => {
    expect(isSafeNoteHref('javascript:alert(1)')).toBe(false);
    expect(isSafeNoteHref('JAVASCRIPT:alert(1)')).toBe(false);
    expect(isSafeNoteHref('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeNoteHref('vbscript:msgbox(1)')).toBe(false);
    expect(isSafeNoteHref('//evil.example/phish')).toBe(false);
    expect(isSafeNoteHref('/notes/voice-agent-barge-in')).toBe(true);
    expect(isSafeNoteHref('#section')).toBe(true);
    expect(isSafeNoteHref('https://whoisdhruv.com')).toBe(true);

    const segments = parseInlineSegments('Click [bad](javascript:alert(1)) or [ok](/notes).');
    expect(segments).toEqual([
      { type: 'text', text: 'Click ' },
      { type: 'text', text: 'bad' },
      { type: 'text', text: ' or ' },
      { type: 'link', label: 'ok', href: '/notes' },
      { type: 'text', text: '.' },
    ]);
  });

  it('formats ISO dates deterministically', () => {
    expect(formatLabNoteDate('2026-11-28')).toBe('Nov 28, 2026');
    expect(formatLabNoteDate('2026-01-05')).toBe('Jan 5, 2026');
  });
});

describe('labNotes.server loader and single-source wiring', () => {
  it('loads the 3 engineering notes sorted newest-first', () => {
    const notes = loadLabNotes();
    expect(notes).toHaveLength(3);
    expect(notes.map((n) => n.slug)).toEqual([
      'voice-agent-barge-in',
      'sub-400ms-portfolio-on-1gb-vms',
      'azure-backend-cost-and-latency',
    ]);
    expect(getLabNoteSlugs()).toEqual(notes.map((n) => n.slug));

    for (const note of notes) {
      expect(note.title.length).toBeGreaterThan(10);
      expect(note.summary.length).toBeGreaterThan(20);
      expect(note.blocks.length).toBeGreaterThan(3);
    }
  });

  it('resolves notes by slug and rejects invalid slugs', () => {
    const found = getLabNoteBySlug('voice-agent-barge-in');
    expect(found?.project).toBe('personal-portfolio');
    expect(getLabNoteBySlug('does-not-exist')).toBeNull();
    expect(getLabNoteBySlug('../etc/passwd')).toBeNull();
  });

  it('auto-ingests content/notes/*.md in loadFacts() with category notes', () => {
    const facts = loadFacts(path.resolve(process.cwd(), 'content', 'facts'));
    const noteFacts = facts.filter((fact) => fact.category === 'notes');

    expect(noteFacts.map((f) => f.id)).toEqual([
      'note-azure-backend-cost-and-latency',
      'note-sub-400ms-portfolio-on-1gb-vms',
      'note-voice-agent-barge-in',
    ]);

    const voiceFact = noteFacts.find((f) => f.id === 'note-voice-agent-barge-in');
    expect(voiceFact).toMatchObject({
      category: 'notes',
      anchor: false,
      slug: 'personal-portfolio',
      priority: 9,
    });
    expect(voiceFact?.tags).toContain('gemini-live');
  });

  it('builds /notes.md, /llms.txt, and /llms-full.txt from the same notes source', () => {
    const notesMd = buildNotesMarkdown();
    expect(notesMd).toContain('# Dhruv Mishra — Engineering Notes');
    expect(notesMd).toContain('Interruptible Voice Agents with Gemini Live & 25+ Site Tools');
    expect(notesMd).toContain('Sub-400ms LCP Next.js 16 on 1 GB VMs Behind Cloudflare');
    expect(notesMd).toContain('Principles Behind Cutting $240K/yr on a 7B Req/Day Azure Backend');

    const llmsTxt = buildLlmsTxt();
    expect(llmsTxt).toContain('[Engineering Notes](https://whoisdhruv.com/notes.md)');

    const llmsFull = buildLlmsFullTxt();
    expect(llmsFull).toContain('## Engineering Notes');
    expect(llmsFull).toContain('Interruptible Voice Agents with Gemini Live & 25+ Site Tools');
  });

  it('wires /notes into navigation paths, actions, and voice invocation', () => {
    expect(VALID_NAVIGATION_PATHS).toContain('/notes');
    expect(getActionFallbackReply({ navigateTo: '/notes' })).toBe('Opening the notes.');
    expect(topicFromPath('/notes')).toBe('notes');
    expect(topicFromPath('/notes/voice-agent-barge-in')).toBe('notes');
  });
});

describe('loadFacts with custom isolated notesDir', () => {
  let tempRoot: string;

  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lab-notes-facts-'));
  });

  afterEach(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  });

  it('ingests sibling notes directory when rootDir is named facts', () => {
    const factsDir = path.join(tempRoot, 'facts');
    const notesDir = path.join(tempRoot, 'notes');
    fs.mkdirSync(path.join(factsDir, 'core'), { recursive: true });
    fs.mkdirSync(notesDir, { recursive: true });

    fs.writeFileSync(
      path.join(factsDir, 'core', 'id.md'),
      '---\nid: core-id\nanchor: true\npriority: 10\n---\n\nCore fact.',
      'utf8',
    );
    fs.writeFileSync(
      path.join(notesDir, 'sample-note.md'),
      '---\nslug: sample-note\ntitle: Sample Note\nsummary: Short summary.\ndate: 2026-11-01\nreadingTime: 2 min read\ntags: [perf, caching]\nproject: personal-portfolio\npriority: 7\n---\n\nBody text.',
      'utf8',
    );

    const facts = loadFacts(factsDir);
    expect(facts.map((f) => f.id)).toEqual(['core-id', 'note-sample-note']);
    const noteFact = facts.find((f) => f.id === 'note-sample-note');
    expect(noteFact).toMatchObject({
      category: 'notes',
      anchor: false,
      slug: 'personal-portfolio',
      priority: 7,
      tags: ['perf', 'caching'],
    });
    expect(noteFact?.text).toContain('# Sample Note');
    expect(noteFact?.text).toContain('Short summary.');
    expect(noteFact?.text).toContain('Body text.');
  });
});
