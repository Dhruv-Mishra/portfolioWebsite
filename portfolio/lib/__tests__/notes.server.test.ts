import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NextRequest } from 'next/server';
import { GET } from '@/app/api/guestbook/route';
import { findNoteForReview, getApprovedNotes, NOTES_TIMEOUT_MS, saveNote, setNoteStatus } from '@/lib/notes.server';
import { stubNotesCloudflare } from './helpers/notesCloudflare';

let cloudflare: ReturnType<typeof stubNotesCloudflare>;
const keyFromEmail = (index = 0) => /\/guestbook\/review\/([\w-]+)/.exec(cloudflare.emails[index].text)![1];

beforeEach(() => { cloudflare = stubNotesCloudflare(); });
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('a note from visitor to wall', () => {
  it.each(['guestbook', 'matrix'] as const)('keeps a %s note off the wall until its emailed link approves it', async (kind) => {
    const note = { kind, name: "A_*[visitor]'; --", message: 'A lovely wall!\nKeep [making] things @home.', sketch: '0:12,40 18,32' };
    await saveNote(note);
    expect(await getApprovedNotes(kind)).toEqual([]);

    const key = keyFromEmail();
    expect(await findNoteForReview(key)).toMatchObject({ kind, status: 'pending', entry: { name: note.name, message: note.message } });
    await setNoteStatus(key, 'approved');
    expect(await getApprovedNotes(kind)).toEqual([
      { id: 1, name: note.name, message: note.message, sketch: note.sketch, createdAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:]{8}Z$/) },
    ]);
    expect(await getApprovedNotes(kind === 'matrix' ? 'guestbook' : 'matrix')).toEqual([]);

    await setNoteStatus(key, 'declined');
    expect(await getApprovedNotes(kind)).toEqual([]);
  });

  it('decides only the note its key belongs to, and nothing for a made-up key', async () => {
    await saveNote({ kind: 'guestbook', message: 'first note' });
    await saveNote({ kind: 'guestbook', message: 'second note' });
    await setNoteStatus(keyFromEmail(1), 'approved');
    for (const key of ['', '%', 'x'.repeat(43), "' OR 1=1 --"]) {
      expect(await findNoteForReview(key)).toBeNull();
      await setNoteStatus(key, 'approved');
    }
    expect((await getApprovedNotes('guestbook')).map((entry) => entry.message)).toEqual(['second note']);
  });

  it('still saves the note when the email fails', async () => {
    const answer = cloudflare.fetchMock.getMockImplementation()!;
    cloudflare.fetchMock.mockImplementation(async (url, init) => String(url).includes('/email/') ? new Response(null, { status: 500 }) : answer(url, init));
    await saveNote({ kind: 'guestbook', message: 'Hello wall' });
    expect(cloudflare.rows()).toHaveLength(1);
    await vi.waitFor(() => expect(console.error).toHaveBeenCalled());
  });
});

describe('approved notes loading', () => {
  it('lists the newest 100 first', async () => {
    const insert = cloudflare.db.prepare("INSERT INTO notes (kind, status, message, created_at, review_key) VALUES ('guestbook', 'approved', ?, ?, ?)");
    for (let i = 0; i < 101; i++) insert.run(`note ${i}`, new Date(Date.UTC(2026, 0, 1 + i)).toISOString(), String(i));
    const entries = await getApprovedNotes('guestbook');
    expect(entries).toHaveLength(100);
    expect(entries[0].message).toBe('note 100');
  });

  it('fails loudly when storage is missing or down, so it never looks like an empty wall', async () => {
    cloudflare.fetchMock.mockResolvedValue(new Response(null, { status: 503 }));
    await expect(getApprovedNotes('guestbook')).rejects.toThrow('503');
    expect((await GET()).status).toBe(503);
    vi.stubEnv('NOTES_API_TOKEN', '');
    await expect(getApprovedNotes('guestbook')).rejects.toThrow('not configured');
  });

  it('gives up on a hung request', async () => {
    vi.useFakeTimers();
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(new DOMException('Aborted', 'TimeoutError')), ms);
      return controller.signal;
    });
    cloudflare.fetchMock.mockImplementation((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
    }));
    const assertion = expect(getApprovedNotes('guestbook')).rejects.toThrow('Aborted');
    await vi.advanceTimersByTimeAsync(NOTES_TIMEOUT_MS);
    await assertion;
  });

  it('rate limits public GET to 60 requests per minute per trusted IP', async () => {
    vi.useFakeTimers();
    const request = (ip: string) => new Request('http://localhost/api/guestbook', { headers: { 'x-real-ip': ip } }) as NextRequest;
    for (let index = 0; index < 60; index++) expect((await GET(request('192.0.2.60'))).status).toBe(200);
    const limited = await GET(request('::ffff:192.0.2.60'));
    expect(limited.status).toBe(429);
    expect(limited.headers.get('Retry-After')).toBe('60');
    expect(cloudflare.fetchMock).toHaveBeenCalledTimes(60);
    expect((await GET(request('192.0.2.61'))).status).toBe(200);
    vi.advanceTimersByTime(60_000);
    const recovered = await GET(request('192.0.2.60'));
    expect(recovered.status).toBe(200);
    expect(recovered.headers.get('Cache-Control')).toContain('s-maxage=600');
  });
});
