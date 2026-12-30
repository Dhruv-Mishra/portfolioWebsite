import { SITE } from '@/lib/links';

/** The Person node every page emits (app/layout.tsx), spelled out so parsers that read one block still see a name. */
export const AUTHOR_LD = { '@type': 'Person', '@id': `${SITE.url}/#person`, name: SITE.name, url: `${SITE.url}/about` } as const;

/** The trail search results show in place of the URL: Home, then the given pages from the top down. */
export function breadcrumbLd(...trail: ReadonlyArray<readonly [name: string, path: `/${string}`]>) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: [['Home', ''] as const, ...trail].map(([name, path], index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name,
      item: `${SITE.url}${path}`,
    })),
  };
}

export function graphLd(...nodes: object[]): string {
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': nodes });
}
