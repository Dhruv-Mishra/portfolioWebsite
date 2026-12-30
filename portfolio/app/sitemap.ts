import type { MetadataRoute } from 'next';
import { loadLabNotes } from '@/lib/labNotes.server';
import { SITE } from '@/lib/links';
import { getProjectThumbnail, PROJECTS } from '@/lib/projects';

export const dynamic = 'force-static';

// Only canonical, indexable HTML pages: the Markdown mirrors point their canonical at these. Only the notes carry
// `lastModified`, because a build timestamp would claim every page changed on each deploy.
export default function sitemap(): MetadataRoute.Sitemap {
  const notes = loadLabNotes();
  return [
    { url: SITE.url },
    { url: `${SITE.url}/about` },
    { url: `${SITE.url}/projects` },
    ...PROJECTS.map((project) => ({
      url: `${SITE.url}/projects/${project.slug}`,
      images: [`${SITE.url}${getProjectThumbnail(project)}`],
    })),
    { url: `${SITE.url}/notes`, lastModified: notes[0]?.date },
    ...notes.map((note) => ({ url: `${SITE.url}/notes/${note.slug}`, lastModified: note.date })),
    { url: `${SITE.url}/chat` },
    { url: `${SITE.url}/guestbook` },
    { url: `${SITE.url}/stickers` },
  ];
}
