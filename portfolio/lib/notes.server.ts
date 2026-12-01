import 'server-only';

/**
 * Shared GitHub-issue-backed note store.
 *
 * Used by TWO surfaces:
 *   - `/guestbook` (kind: "guestbook") — the longstanding visitor wall.
 *   - `/matrix-notes` (kind: "matrix") — the secret post-escape notes wall,
 *     unlocked only by clicking ESCAPE THE MATRIX inside the matrix overlay.
 *
 * Why share instead of forking? Both surfaces have the same storage needs:
 *   - A pending-review queue + human approval step via a GitHub label flip.
 *   - Input validation (length, URL-ban, honeypot) at the route level.
 *   - Markdown-escaping to neuter injection on the issue body we render.
 *   - Minimal issue bodies that omit visitor network/browser metadata.
 *
 * Parameterizing the labels + env var names is the ONLY difference between
 * the two surfaces. Extracting this module keeps sanitization and persistence
 * behavior consistent while route-level rate limiting remains independent.
 *
 * Contract:
 *   - `kind` is the discriminator — "guestbook" or "matrix".
 *   - Each kind reads its own `GITHUB_{KIND}_REPO` / `GITHUB_{KIND}_TOKEN` env
 *     pair, with the existing guestbook env vars as the legacy fallback so
 *     live deployments keep working without re-provisioning. Matrix notes
 *     re-use the guestbook repo by default (falling back through the same
 *     chain guestbook uses today).
 *   - Pending label is `{kind}-pending`; approved label is `{kind}-approved`.
 *     Dhruv relabels `pending → approved` from the GitHub UI to publish.
 *   - Issue body shape is the SAME across kinds so `parseIssueBody` in
 *     `lib/guestbook.ts` handles both.
 */

import { GITHUB_API_VERSION, GITHUB_API_TIMEOUT_MS } from '@/lib/llmConfig';
import { parseIssueBody, type GuestbookEntry } from '@/lib/guestbook';
import { parseGuestbookSketch } from '@/lib/guestbookSketch';
import { sanitizeMarkdown } from '@/lib/markdownEscape';

/** Note kind discriminator. Controls label names + env var lookup. */
export type NoteKind = 'guestbook' | 'matrix';

/**
 * Resolve the GitHub repo for the given note kind. Falls back to the
 * guestbook/feedback env chain so matrix notes deploy zero-config on top
 * of an existing guestbook install. Returns undefined if nothing is set —
 * callers should 500 with a "not configured" message in that case.
 */
export function resolveNotesRepo(kind: NoteKind): string | undefined {
  if (kind === 'matrix') {
    return (
      process.env.GITHUB_MATRIX_NOTES_REPO?.trim() ||
      process.env.GITHUB_GUESTBOOK_REPO?.trim() ||
      process.env.GITHUB_FEEDBACK_REPO?.trim() || undefined
    );
  }
  // guestbook
  return process.env.GITHUB_GUESTBOOK_REPO?.trim() || process.env.GITHUB_FEEDBACK_REPO?.trim() || undefined;
}

/** Resolve the GitHub token for the given note kind — same fallback chain. */
export function resolveNotesToken(kind: NoteKind): string | undefined {
  if (kind === 'matrix') {
    return (
      process.env.GITHUB_MATRIX_NOTES_TOKEN?.trim() ||
      process.env.GITHUB_GUESTBOOK_TOKEN?.trim() ||
      process.env.GITHUB_FEEDBACK_TOKEN?.trim() || undefined
    );
  }
  return process.env.GITHUB_GUESTBOOK_TOKEN?.trim() || process.env.GITHUB_FEEDBACK_TOKEN?.trim() || undefined;
}

function pendingLabel(kind: NoteKind): string {
  return kind === 'matrix' ? 'matrix-notes-pending' : 'guestbook-pending';
}

function approvedLabel(kind: NoteKind): string {
  return kind === 'matrix' ? 'matrix-notes-approved' : 'guestbook-approved';
}

function issuePrefix(kind: NoteKind): string {
  return kind === 'matrix' ? '[matrix-notes]' : '[guestbook]';
}

interface CreatePendingIssueArgs {
  kind: NoteKind;
  message: string;
  name: string;
  ip: string;
  sketch?: string;
}

/**
 * Create a `{kind}-pending` GitHub issue. Dhruv relabels to `{kind}-approved`
 * from the GitHub UI to surface the entry on the wall.
 *
 * Throws on network failure / non-2xx response. 10s upstream timeout via
 * AbortController. Sanitizes markdown-injection vectors on both the message
 * and the signer name before embedding them into the issue body.
 */
export async function createPendingNoteIssue({
  kind,
  message,
  name,
  sketch,
}: CreatePendingIssueArgs): Promise<void> {
  const repo = resolveNotesRepo(kind);
  const token = resolveNotesToken(kind);
  if (!repo || !token) {
    throw new Error(`${kind} notes not configured`);
  }

  const sanitizedMessage = sanitizeMarkdown(message);
  const sanitizedName = sanitizeMarkdown(name || 'Anonymous');
  const validatedSketch = sketch && parseGuestbookSketch(sketch) ? sketch.trim() : undefined;

  const title =
    `${issuePrefix(kind)} ${sanitizedMessage.slice(0, 50)}${sanitizedMessage.length > 50 ? '...' : ''}`;

  const bodyLines = [
    '## Message',
    '',
    sanitizedMessage,
    '',
    '## Name',
    '',
    sanitizedName,
  ];

  if (validatedSketch) {
    bodyLines.push('', '## Sketch', '', '```sketch', validatedSketch, '```');
  }

  bodyLines.push('', `_Submitted via portfolio website ${kind === 'matrix' ? 'matrix-notes' : 'guestbook'}_`);

  const issueBody = bodyLines.join('\n');

  const res = await fetch(`https://api.github.com/repos/${repo}/issues`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${token}`,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': GITHUB_API_VERSION,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      title,
      body: issueBody,
      labels: [pendingLabel(kind)],
    }),
    signal: AbortSignal.timeout(GITHUB_API_TIMEOUT_MS),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => 'Unknown error');
    throw new Error(`GitHub API error (${res.status}): ${errText}`);
  }
}

interface GitHubIssueSummary {
  number: number;
  body: string | null;
  created_at: string;
}

export interface GetApprovedNotesOptions {
  cacheMode?: 'no-store' | 'revalidate';
}

/**
 * Fetch all `{kind}-approved` GitHub issues, parse bodies, and return a clean
 * entry list. Used by the wall SSR render — invokes GitHub directly (not our
 * own GET route) to save a hop during `revalidate` regeneration.
 *
 * Throws on missing configuration or upstream failure so callers can distinguish
 * an unavailable wall from a successfully loaded empty one.
 */
export async function getApprovedNotes(
  kind: NoteKind,
  options: GetApprovedNotesOptions = {},
): Promise<GuestbookEntry[]> {
  const repo = resolveNotesRepo(kind);
  const token = resolveNotesToken(kind);
  if (!repo || !token) throw new Error(`${kind} notes not configured`);

  const cacheInit: RequestInit = options.cacheMode === 'no-store'
    ? { cache: 'no-store' }
    : { next: { revalidate: 60 } };

  try {
    // One GitHub page (100 notes) is plenty for this small wall; upstream pagination can wait.
    const res = await fetch(
      `https://api.github.com/repos/${repo}/issues?labels=${approvedLabel(
        kind,
      )}&state=open&per_page=100&sort=created&direction=desc`,
      {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Accept': 'application/vnd.github+json',
          'X-GitHub-Api-Version': GITHUB_API_VERSION,
        },
        signal: AbortSignal.timeout(GITHUB_API_TIMEOUT_MS),
        ...cacheInit,
      },
    );

    if (!res.ok) {
      throw new Error(`GitHub list issues failed (${res.status})`);
    }

    const issues = (await res.json()) as GitHubIssueSummary[];
    return issues.map((issue) => {
      const { message, name, sketch } = parseIssueBody(issue.body ?? '');
      return sketch
        ? { id: issue.number, message, name, createdAt: issue.created_at, sketch }
        : { id: issue.number, message, name, createdAt: issue.created_at };
    });
  } catch (err) {
    console.error(`[${kind}] getApprovedNotes failed:`, err);
    throw err;
  }
}
