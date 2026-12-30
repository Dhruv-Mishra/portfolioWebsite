import { notFound } from 'next/navigation';
import { formatLabNoteDate } from '@/lib/labNotes';
import { getLabNoteBySlug, getLabNoteSlugs } from '@/lib/labNotes.server';
import { OG_CARD_SIZE, renderOgCard } from '@/lib/ogCard';

export const dynamic = 'force-static';
export const dynamicParams = false;
export const size = OG_CARD_SIZE;
export const contentType = 'image/png';
export const alt = 'Engineering note card';

export function generateStaticParams(): Array<{ slug: string }> {
  return getLabNoteSlugs().map((slug) => ({ slug }));
}

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const note = getLabNoteBySlug((await params).slug);
  if (!note) notFound();

  return renderOgCard({
    badge: 'Engineering note',
    accent: '#0284c7',
    date: formatLabNoteDate(note.date),
    aside: note.readingTime,
    title: note.title,
    summary: note.summary,
    pills: note.tags.slice(0, 4),
    path: `/notes/${note.slug}`,
  });
}
