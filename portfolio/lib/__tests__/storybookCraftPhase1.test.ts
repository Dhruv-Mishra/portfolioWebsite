import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Navigation from '@/components/Navigation';
import { pageTurn } from '@/lib/pageTurn';
import RouteLink from '@/components/RouteLink';
import { READING_TOKENS } from '@/lib/designTokens';

const mockState = vi.hoisted(() => ({
  pathname: '/',
  linkPending: false,
  focusInChrome: false,
}));

vi.mock('next/link', () => ({
  default: ({ children, ...props }: { children: React.ReactNode; [key: string]: unknown }) =>
    React.createElement('a', props, children),
  useLinkStatus: () => ({ pending: mockState.linkPending }),
}));

vi.mock('next/navigation', () => ({
  usePathname: () => mockState.pathname,
}));

vi.mock('@/hooks/useRoutePrefetch', () => ({
  useRoutePrefetch: () => ({}),
}));

vi.mock('@/lib/haptics', () => ({
  useAppHaptics: () => ({ navigate: vi.fn() }),
}));

const renderers: TestRenderer.ReactTestRenderer[] = [];

class FakeScroller {
  scrollTop = 0;
  clientHeight = 800;
  scrollHeight = 4000;
  isConnected = true;
  matches = () => true;
}

async function render(element: React.ReactElement) {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(element);
  });
  renderers.push(renderer);
  return renderer;
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('React', React);
  mockState.pathname = '/';
  mockState.linkPending = false;
  mockState.focusInChrome = false;
  const doc = Object.assign(new EventTarget(), {
    querySelector: () => mockState.focusInChrome ? {} : null,
  });
  const win = Object.assign(new EventTarget(), {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    requestAnimationFrame: (cb: FrameRequestCallback) => globalThis.setTimeout(() => cb(performance.now()), 16),
    cancelAnimationFrame: (id: number) => globalThis.clearTimeout(id),
    location: { get pathname() { return mockState.pathname; } },
  });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', win);
  vi.stubGlobal('requestAnimationFrame', win.requestAnimationFrame);
  vi.stubGlobal('cancelAnimationFrame', win.cancelAnimationFrame);
  vi.stubGlobal('HTMLElement', FakeScroller);
});

afterEach(async () => {
  for (const renderer of renderers.splice(0)) {
    await act(async () => renderer.unmount());
  }
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Navigation and route feedback', () => {
  it('highlights Projects on nested /projects/* routes and sets --tab-y without jump', async () => {
    mockState.pathname = '/projects/hybrid-search';
    const view = await render(React.createElement(Navigation));
    const links = view.root.findAllByType('a');
    expect(links).toHaveLength(5);

    const projectsLink = links.find((node) => node.props.href === '/projects')!;
    const homeLink = links.find((node) => node.props.href === '/')!;
    const aboutLink = links.find((node) => node.props.href === '/about')!;

    expect(projectsLink.props['aria-current']).toBe('page');
    expect(homeLink.props['aria-current']).toBeUndefined();
    expect(aboutLink.props['aria-current']).toBeUndefined();

    const projectsTab = projectsLink.findByType('div');
    expect(projectsTab.props.style['--tab-y']).toBe('-5px');
  });

  it.each([
    ['/projects', '/', 'back'],
    ['/projects', '/about', 'forward'],
    ['/notes/zero-latency-rag', '/chat', 'forward'],
    ['/about', '/notes', 'back'],
    ['/projects', '/projects/cropio', 'forward'],
    ['/projects/cropio', '/projects', 'back'],
  ])('turns the page from %s to %s: %s', (from, to, turn) => {
    expect(pageTurn(from, to)).toBe(turn);
  });

  it('signals a pending link immediately and clears it even when the pathname never changed', async () => {
    const link = () => React.createElement(RouteLink, { href: '/projects' }, 'Projects');
    const view = await render(link());
    const markers = () => view.root.findAll((node) => node.props['data-route-pending'] !== undefined);
    expect(markers()).toHaveLength(0);
    mockState.linkPending = true;
    await act(async () => view.update(link()));
    expect(markers()).toHaveLength(1);
    mockState.linkPending = false;
    await act(async () => view.update(link()));
    expect(markers()).toHaveLength(0);
  });
});

describe('Tabs step aside while reading down a page', () => {
  let page: FakeScroller;
  beforeEach(() => { page = new FakeScroller(); });
  const scrollTo = (top: number) => act(async () => {
    page.scrollTop = top;
    const event = new Event('scroll');
    Object.defineProperty(event, 'target', { value: page });
    document.dispatchEvent(event);
    await vi.advanceTimersByTimeAsync(20);
  });

  it('tucks on the way down and returns on scroll-up, at the end, and on a new page', async () => {
    const view = await render(React.createElement(Navigation));
    const tucked = () => view.root.findByType('nav').props['data-tucked'];

    await scrollTo(READING_TOKENS.hideAfterPx - 10);
    expect(tucked()).toBeUndefined();
    await scrollTo(900);
    expect(tucked()).toBe(true);
    await scrollTo(860);
    expect(tucked()).toBeUndefined();
    await scrollTo(1400);
    expect(tucked()).toBe(true);
    await scrollTo(page.scrollHeight - page.clientHeight);
    expect(tucked()).toBeUndefined();

    await scrollTo(1200);
    await scrollTo(1400);
    expect(tucked()).toBe(true);
    page.scrollHeight = page.scrollTop + page.clientHeight;
    await act(async () => {
      window.dispatchEvent(new Event('resize'));
      await vi.advanceTimersByTimeAsync(20);
    });
    expect(tucked()).toBeUndefined();
  });

  it('starts every page with its tabs in view, whatever the last one was doing', async () => {
    const view = await render(React.createElement(Navigation));
    const tucked = () => view.root.findByType('nav').props['data-tucked'];
    const open = async (pathname: string) => {
      page.isConnected = false;
      page = new FakeScroller();
      mockState.pathname = pathname;
      await act(async () => view.update(React.createElement(Navigation)));
    };

    await scrollTo(400);
    await scrollTo(900);
    expect(tucked()).toBe(true);
    await open('/projects');
    expect(tucked()).toBeUndefined();
    await open('/');
    expect(tucked()).toBeUndefined();

    await scrollTo(400);
    page.scrollTop = 900;
    const late = new Event('scroll');
    Object.defineProperty(late, 'target', { value: page });
    document.dispatchEvent(late);
    await open('/projects');
    await act(async () => { await vi.advanceTimersByTimeAsync(20); });
    expect(tucked()).toBeUndefined();

    // Back restores the scroll position in one jump, which is not reading.
    await scrollTo(2000);
    expect(tucked()).toBeUndefined();
  });

  it('stays put for keyboard users, and a tap on a tucked tab brings the tabs back instead of navigating', async () => {
    const view = await render(React.createElement(Navigation));
    const nav = () => view.root.findByType('nav').props;

    mockState.focusInChrome = true;
    await scrollTo(200);
    await scrollTo(900);
    expect(nav()['data-tucked']).toBeUndefined();

    mockState.focusInChrome = false;
    await scrollTo(1300);
    expect(nav()['data-tucked']).toBe(true);
    const tap = { preventDefault: vi.fn(), stopPropagation: vi.fn() };
    await act(async () => nav().onClickCapture(tap));
    expect(tap.preventDefault).toHaveBeenCalled();
    expect(nav()['data-tucked']).toBeUndefined();
    expect(nav().onClickCapture).toBeUndefined();
  });
});
