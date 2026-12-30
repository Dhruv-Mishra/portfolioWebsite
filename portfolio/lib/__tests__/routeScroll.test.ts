import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const route = vi.hoisted(() => ({ pathname: '/projects' }));
vi.mock('next/navigation', () => ({ usePathname: () => route.pathname }));

import RouteScrollSurface from '@/components/RouteScrollSurface';

let page: { scrollTop: number };
let view: TestRenderer.ReactTestRenderer;
const location = { pathname: '/projects' };

const surface = () => React.createElement(RouteScrollSurface, null, 'page');
const render = (pathname: string) => act(() => {
  route.pathname = pathname;
  view.update(surface());
});
/** Next's own popstate listener: a parent's, so added after ours, and the page has been swapped by the time it returns. */
const nextRouter = () => { if (location.pathname !== route.pathname) render(location.pathname); };
function go(pathname: string, how: 'link' | 'back') {
  location.pathname = pathname;
  if (how === 'back') window.dispatchEvent(new Event('popstate'));
  else render(pathname);
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  location.pathname = route.pathname = '/projects';
  vi.stubGlobal('window', Object.assign(new EventTarget(), { location }));
  await act(async () => {
    view = TestRenderer.create(surface(), { createNodeMock: () => (page = { scrollTop: 0 }) });
  });
  window.addEventListener('popstate', nextRouter);
});
afterEach(async () => {
  await act(async () => view.unmount());
  vi.unstubAllGlobals();
});

it('reopens a page where it was left on Back, and at the top from a link', () => {
  page.scrollTop = 2400;
  go('/projects/cropio', 'link');
  expect(page.scrollTop).toBe(0);

  go('/projects', 'back');
  expect(page.scrollTop).toBe(2400);

  go('/about', 'link');
  go('/projects', 'link');
  expect(page.scrollTop).toBe(0);
});

it('does not mistake Back inside a page, such as closing a project, for a return', () => {
  page.scrollTop = 900;
  go('/about', 'link');
  window.dispatchEvent(new Event('popstate'));
  go('/projects', 'link');
  expect(page.scrollTop).toBe(0);
});
