import Link from 'next/link';
import { WavyUnderline } from '@/components/ui/WavyUnderline';
import GuestbookForm from '@/components/GuestbookForm';
import GuestbookPendingEmptyGate from '@/components/GuestbookPendingEmptyGate';
import GuestbookPendingNotes from '@/components/GuestbookPendingNotes';
import GuestbookWall from '@/components/GuestbookWall';
import { GuestbookEmptyState } from '@/components/GuestbookEmptyState';
import { getApprovedEntries } from '@/lib/guestbook.server';
import { GUESTBOOK_LIMITS } from '@/lib/designTokens';

/**
 * Guestbook wall page.
 *
 * Server component with `revalidate = 60` — pairs with Cloudflare edge cache for
 * low-latency rendering. Fetches approved entries directly from GitHub (no extra hop
 * through our own /api/guestbook) and renders them in a masonry layout.
 *
 * v1 pagination: page 1 renders the most-recent `notesPerPage` entries; a placeholder
 * "see older notes" tile links to `?page=2` when more exist. Full pagination is a future
 * enhancement — keeping the contract stable now.
 */
export const revalidate = 60;

interface GuestbookPageProps {
  searchParams: Promise<{ page?: string }>;
}

export default async function GuestbookPage({ searchParams }: GuestbookPageProps) {
  const resolvedSearch = await searchParams;
  const rawPage = Number.parseInt(resolvedSearch.page ?? '1', 10);
  const currentPage = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;

  const result = await getApprovedEntries().catch(() => null);
  const allEntries = result ?? [];
  const unavailable = result === null;

  const pageSize = GUESTBOOK_LIMITS.notesPerPage;
  const offset = (currentPage - 1) * pageSize;
  const pageEntries = allEntries.slice(offset, offset + pageSize);
  const hasMore = allEntries.length > offset + pageSize;

  const isEmpty = allEntries.length === 0;
  const noteCount = allEntries.length;

  return (
    <div className="max-w-7xl mx-auto pt-2 pb-8 px-4 md:px-8">
      {/* ─── Page header ─── */}
      <header className="text-center">
        <h1 className="font-hand text-[length:var(--t-h1)] leading-[var(--lh-snug)] md:text-[length:var(--t-h1-md)] font-bold text-[var(--c-heading)] inline-block">
          Guestbook
        </h1>
        <WavyUnderline className="max-w-xs mx-auto" />
        <p className="font-hand text-[length:var(--t-lead)] md:text-[length:var(--t-lead-md)] text-[var(--c-ink-muted)] mt-2">
          scribble something on the wall
        </p>

        {/* Meta row — note count + sticker album link */}
        {!unavailable && !isEmpty && (
          <p className="font-hand text-sm opacity-60 mt-2">
            {noteCount} {noteCount === 1 ? 'note' : 'notes'} pinned
            <span className="mx-2" aria-hidden="true">·</span>
            <Link
              href="/stickers"
              className="underline decoration-dotted underline-offset-4 hover:opacity-100 transition-opacity"
            >
              ✎ try the sticker album →
            </Link>
          </p>
        )}
      </header>

      {/* ─── Inline submission form ─── */}
      <div className="mt-8 md:mt-10">
        <GuestbookForm />
      </div>

      <GuestbookPendingNotes approvedEntries={allEntries.map(({ name, message }) => ({ name, message }))} />

      {/* ─── Wall / empty state ─── */}
      {unavailable ? (
        <p role="status" className="mt-12 text-center font-hand text-lg text-[var(--c-ink-muted)]">
          couldn&apos;t load the wall right now ~ refresh in a bit.
        </p>
      ) : isEmpty ? (
        <GuestbookPendingEmptyGate>
          <GuestbookEmptyState />
        </GuestbookPendingEmptyGate>
      ) : (
        <>
          <GuestbookWall entries={pageEntries} />

          {/* Pagination tabs — torn-paper style, centered */}
          {(hasMore || currentPage > 1) && (
            <nav
              aria-label="Guestbook pagination"
              className="flex flex-wrap justify-center items-center gap-4 md:gap-6 mt-16"
            >
              {currentPage > 1 && (
                <Link
                  href={currentPage === 2 ? '/guestbook' : `/guestbook?page=${currentPage - 1}`}
                  className="group relative bg-note-paper border border-yellow-300/40 dark:border-yellow-400/20 px-4 py-2 shadow-sm font-hand text-sm md:text-base text-[var(--c-ink)] min-h-[44px] inline-flex items-center gap-1 rotate-[-1.5deg] hover:rotate-0 hover:shadow-md transition-[transform,box-shadow,opacity] opacity-80 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--c-ink)]/50"
                >
                  <span aria-hidden="true">←</span> newer notes
                </Link>
              )}
              {hasMore && (
                <Link
                  href={`/guestbook?page=${currentPage + 1}`}
                  className="group relative bg-note-paper border border-orange-300/40 dark:border-orange-400/20 px-4 py-2 shadow-sm font-hand text-sm md:text-base text-[var(--c-ink)] min-h-[44px] inline-flex items-center gap-1 rotate-[1.5deg] hover:rotate-0 hover:shadow-md transition-[transform,box-shadow,opacity] opacity-80 hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--c-ink)]/50"
                >
                  see older notes <span aria-hidden="true">→</span>
                </Link>
              )}
            </nav>
          )}
        </>
      )}
    </div>
  );
}
