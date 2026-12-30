import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/image', () => ({ default: () => null }));
vi.mock('@/components/ProjectGridController', () => ({ default: () => null }));
vi.mock('@/components/SettingsPanel', () => ({ default: () => null }));
vi.mock('@/components/ui/AskAiButton', () => ({ AskAiButton: () => null }));
vi.mock('@/components/notes/NoteReadingProgress', () => ({ NoteReadingProgress: () => null }));

import NotePage, { generateMetadata } from '@/app/notes/[slug]/page';
import ProjectsPage from '@/app/projects/page';
import { metadata as settingsMetadata } from '@/app/settings/page';
import sitemap from '@/app/sitemap';
import { getLabNoteSlugs } from '@/lib/labNotes.server';
import { buildLlmsTxt } from '@/lib/llmContent.server';
import { PROJECT_SLUG_LIST } from '@/lib/projectSlugs';

const SITE = 'https://whoisdhruv.com';
const sitemapUrls = sitemap().map((entry) => entry.url);
const detailPaths = [
  ...PROJECT_SLUG_LIST.map((slug) => `/projects/${slug}`),
  ...getLabNoteSlugs().map((slug) => `/notes/${slug}`),
];

describe('search indexing', () => {
  it('lists every case study and note in the sitemap and in llms.txt', () => {
    const llms = buildLlmsTxt();
    for (const path of detailPaths) {
      expect(sitemapUrls).toContain(`${SITE}${path}`);
      expect(llms).toContain(`(${SITE}${path})`);
    }
  });

  it('leaves pages out of the sitemap that should not rank', () => {
    expect(sitemapUrls.filter((url) => /\.(md|txt)$/.test(url))).toEqual([]);
    expect(settingsMetadata.robots).toMatchObject({ index: false, follow: true });
    expect(sitemapUrls).not.toContain(`${SITE}/settings`);
  });

  it('gives crawlers a plain link from the projects page to every case study', () => {
    const html = renderToStaticMarkup(React.createElement(ProjectsPage));
    for (const slug of PROJECT_SLUG_LIST) {
      expect(html).toMatch(new RegExp(`<a[^>]*href="/projects/${slug}"[^>]*data-project-slug="${slug}"`));
    }
  });

  it('describes a note as a dated article by Dhruv under a breadcrumb trail', async () => {
    const params = Promise.resolve({ slug: 'voice-agent-barge-in' });
    const metadata = await generateMetadata({ params });
    expect(metadata.openGraph).toMatchObject({
      type: 'article',
      publishedTime: '2026-11-28',
      images: [{ url: '/notes/voice-agent-barge-in/opengraph-image' }],
    });

    const html = renderToStaticMarkup(await NotePage({ params }));
    const [breadcrumb, article] = JSON.parse(html.match(/ld\+json">(.*?)<\/script>/)![1])['@graph'];
    expect(breadcrumb.itemListElement.map((item: { item: string }) => item.item)).toEqual([
      SITE, `${SITE}/notes`, `${SITE}/notes/voice-agent-barge-in`,
    ]);
    expect(article).toMatchObject({ '@type': 'BlogPosting', datePublished: '2026-11-28', author: { name: 'Dhruv Mishra' } });
  });
});
