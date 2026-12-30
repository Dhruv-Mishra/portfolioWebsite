import type { Metadata } from 'next';
import { SITE } from '@/lib/links';

export const SITE_DESCRIPTION =
  'Dhruv Mishra is a software engineer at Microsoft who builds production AI agents and Azure backends. See his projects and resume, or talk to his AI voice agent.';

export const OG_IMAGE = {
  url: '/resources/og-image.png',
  width: 1200,
  height: 630,
  alt: 'Dhruv Mishra - Software Engineer Portfolio',
} as const;

export interface PageMetadataImage {
  url: string;
  width: number;
  height: number;
  alt: string;
}

interface PageMetadataInput {
  title: string;
  description: string;
  path: `/${string}`;
  socialDescription?: string;
  image?: PageMetadataImage;
  /** Markdown mirror of the page, advertised to AI agents. */
  markdown?: `/${string}.md`;
  /** Marks the page as a dated article in link previews. */
  article?: { publishedTime: string; tags: readonly string[] };
  /** False keeps a page out of search results; links on it still count. */
  index?: false;
}

// Child segments replace (not merge) the root openGraph/twitter objects, so
// every page rebuilds them here to keep the shared preview image and site name.
export function pageMetadata({ title, description, path, socialDescription, image, markdown, article, index }: PageMetadataInput): Metadata {
  const social = socialDescription ?? description;
  const preview = image ?? OG_IMAGE;
  return {
    title,
    description,
    ...(index === false ? { robots: { index, follow: true } } : {}),
    alternates: { canonical: path, ...(markdown ? { types: { 'text/markdown': markdown } } : {}) },
    openGraph: {
      ...(article
        ? { type: 'article', publishedTime: article.publishedTime, authors: [`${SITE.url}/about`], tags: [...article.tags] }
        : { type: 'website' }),
      locale: 'en_US',
      siteName: SITE.name,
      url: `${SITE.url}${path === '/' ? '' : path}`,
      title,
      description: social,
      images: [preview],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description: social,
      images: [preview.url],
    },
  };
}
