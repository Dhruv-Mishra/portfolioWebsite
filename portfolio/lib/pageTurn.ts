import { VALID_NAVIGATION_PATHS } from '@/lib/navigationPaths';

export type PageTurn = 'forward' | 'back';

/** The tabs in the order they hang, then every page without one. */
const TAB_PATHS = ['/', '/projects', '/notes', '/about', '/chat'];
const SITE_ORDER = [...new Set<string>([...TAB_PATHS, ...VALID_NAVIGATION_PATHS])];

export function isRouteMatch(pathname: string, href: string): boolean {
  return pathname === href || (href !== '/' && pathname.startsWith(`${href}/`));
}

/** Which way the page turns: back toward an earlier tab or up to a parent page, otherwise forward. */
export function pageTurn(from: string, to: string): PageTurn {
  const place = (path: string) => SITE_ORDER.findIndex((href) => isRouteMatch(path, href));
  const [start, end] = [place(from), place(to)];
  if (start === end) return to.length < from.length ? 'back' : 'forward';
  return end < start ? 'back' : 'forward';
}
