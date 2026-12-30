import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Navigation from '@/components/Navigation';
import { pageTurn } from '@/lib/pageTurn';
import RouteLink from '@/components/RouteLink';
import StickerGlanceBadge from '@/components/StickerGlanceBadge';

const mockState = vi.hoisted(() => ({
  pathname: '/',
  linkPending: false,
  stickerProgress: { unlocked: 0, total: 14, hasUnseenSticker: false },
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

vi.mock('@/hooks/useStickers', () => ({
  useStickerProgress: () => mockState.stickerProgress,
}));

vi.mock('@/lib/haptics', () => ({
  useAppHaptics: () => ({ navigate: vi.fn() }),
}));

vi.mock('@/components/ui/Tooltip', () => ({
  Tooltip: ({ children }: { children: React.ReactNode }) => children,
}));

const renderers: TestRenderer.ReactTestRenderer[] = [];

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
  mockState.stickerProgress = { unlocked: 0, total: 14, hasUnseenSticker: false };
  const doc = Object.assign(new EventTarget(), {
    documentElement: { dataset: {} as Record<string, string> },
  });
  const win = Object.assign(new EventTarget(), {
    setTimeout: globalThis.setTimeout.bind(globalThis),
    clearTimeout: globalThis.clearTimeout.bind(globalThis),
    requestAnimationFrame: (cb: FrameRequestCallback) => globalThis.setTimeout(() => cb(performance.now()), 16),
    cancelAnimationFrame: (id: number) => globalThis.clearTimeout(id),
    matchMedia: (query: string) => ({ matches: query.includes('fine') }),
  });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', win);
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

describe('StickerGlanceBadge discovery gating and gentle tuck', () => {
  it('stays hidden when unlocked is 0', async () => {
    mockState.stickerProgress = { unlocked: 0, total: 14, hasUnseenSticker: false };
    const view = await render(React.createElement(StickerGlanceBadge));
    expect(view.toJSON()).toBeNull();
  });

  it('enters smoothly when unlocked > 0 and tucks via opacity/translateY instead of unmounting', async () => {
    mockState.stickerProgress = { unlocked: 3, total: 14, hasUnseenSticker: true };
    const view = await render(React.createElement(StickerGlanceBadge));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20);
    });
    const link = view.root.findByType('a');
    expect(link.props.className).toContain('opacity-100');
    expect(link.props.className).toContain('translate-y-0');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });
    const tuckedLink = view.root.findByType('a');
    expect(tuckedLink.props.className).toContain('opacity-0');
    expect(tuckedLink.props.className).toContain('-translate-y-2');
    expect(tuckedLink.props['aria-hidden']).toBe(true);
    expect(tuckedLink.props.tabIndex).toBe(-1);
  });
});
