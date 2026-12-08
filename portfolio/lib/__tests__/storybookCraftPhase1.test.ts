import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Navigation, { RoutePendingMarker } from '@/components/Navigation';
import StickerGlanceBadge from '@/components/StickerGlanceBadge';
import HoverTiltController from '@/components/HoverTiltController';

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

class FakeStyle {
  private values = new Map<string, string>();
  setProperty(name: string, value: string) {
    this.values.set(name, value);
  }
  getPropertyValue(name: string): string {
    return this.values.get(name) ?? '';
  }
}

class FakeNode {
  parentElement: FakeElement | null = null;
  contains(node: unknown): boolean {
    if (node === this) return true;
    if (node instanceof FakeNode) {
      let current: FakeNode | null = node.parentElement;
      while (current) {
        if (current === this) return true;
        current = current.parentElement;
      }
    }
    return false;
  }
}

class FakeElement extends FakeNode {
  style = new FakeStyle();
  dataset: Record<string, string> = {};
  isConnected = true;
  previousElementSibling: FakeElement | null = null;
  constructor(
    readonly tagName: string,
    readonly attrs: Record<string, string> = {},
    readonly textContent = '',
  ) {
    super();
    if (attrs['data-tilt-3d']) {
      this.dataset.tilt3d = attrs['data-tilt-3d'];
    }
  }
  closest(selector: string): FakeElement | null {
    const attr = selector.slice(1, -1);
    if (attr in this.attrs) return this;
    return this.parentElement?.closest(selector) ?? null;
  }
  getBoundingClientRect(): DOMRect {
    return {
      left: 0,
      top: 0,
      width: 200,
      height: 100,
      right: 200,
      bottom: 100,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    };
  }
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

describe('Navigation prefix matching, --tab-y, and RoutePendingFlag grace timeout', () => {
  it('highlights Projects on nested /projects/* routes and sets --tab-y without jump', async () => {
    mockState.pathname = '/projects/hybrid-search';
    const view = await render(React.createElement(Navigation));
    const links = view.root.findAllByType('a');
    expect(links).toHaveLength(4);

    const projectsLink = links.find((node) => node.props.href === '/projects')!;
    const homeLink = links.find((node) => node.props.href === '/')!;
    const aboutLink = links.find((node) => node.props.href === '/about')!;

    expect(projectsLink.props['aria-current']).toBe('page');
    expect(projectsLink.props.transitionTypes).toBeUndefined();
    expect(homeLink.props.transitionTypes).toEqual(['page-back']);
    expect(aboutLink.props.transitionTypes).toEqual(['page-forward']);

    const projectsTab = projectsLink.findByType('div');
    expect(projectsTab.props.style['--tab-y']).toBe('-5px');
    expect(projectsTab.props.style.transform).toBe('translateY(var(--tab-y, -25px))');
  });

  it('computes deterministic transition directions from canonical routes like /notes', async () => {
    mockState.pathname = '/notes/zero-latency-rag';
    const view = await render(React.createElement(Navigation));
    const links = view.root.findAllByType('a');
    const byHref = Object.fromEntries(links.map((node) => [node.props.href, node.props.transitionTypes]));
    expect(byHref['/']).toEqual(['page-back']);
    expect(byHref['/projects']).toEqual(['page-back']);
    expect(byHref['/about']).toEqual(['page-back']);
    expect(byHref['/chat']).toEqual(['page-forward']);
  });

  it('skips data-route-pending for fast (<150ms) transitions and sets it cleanly on slow transitions', async () => {
    mockState.linkPending = true;
    const fastView = await render(React.createElement(RoutePendingMarker));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(120);
    });
    expect(document.documentElement.dataset.routePending).toBeUndefined();
    await act(async () => {
      fastView.unmount();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
    expect(document.documentElement.dataset.routePending).toBeUndefined();

    const slowView = await render(React.createElement(RoutePendingMarker));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(160);
    });
    expect(document.documentElement.dataset.routePending).toBe('1');
    await act(async () => {
      slowView.unmount();
    });
    expect(document.documentElement.dataset.routePending).toBeUndefined();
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

describe('HoverTiltController deterministic tilt and smooth 3D damping', () => {
  it('assigns deterministic tilt without re-rolling and damps 3D tilt back to 0deg on leave', async () => {
    vi.stubGlobal('Node', FakeNode);
    vi.stubGlobal('Element', FakeElement);
    await render(React.createElement(HoverTiltController));

    const card = new FakeElement('DIV', { 'data-hover-tilt': '', 'data-tilt-3d': 'paper' }, 'Project Alpha');
    const dispatchOver = (clientX: number, clientY: number) => {
      const ev = new Event('pointerover');
      Object.defineProperties(ev, {
        pointerType: { value: 'mouse' },
        target: { value: card },
        relatedTarget: { value: null },
        clientX: { value: clientX },
        clientY: { value: clientY },
      });
      document.dispatchEvent(ev);
    };
    const dispatchOut = () => {
      const ev = new Event('pointerout');
      Object.defineProperties(ev, {
        target: { value: card },
        relatedTarget: { value: null },
      });
      document.dispatchEvent(ev);
    };

    dispatchOver(180, 15);
    const firstTilt = card.style.getPropertyValue('--hover-tilt');
    expect(firstTilt).toMatch(/^-?0\.\d{2}deg$/);
    expect(card.dataset.tiltActive).toBe('1');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(240);
    });
    const activeRx = parseFloat(card.style.getPropertyValue('--tilt-rx'));
    const activeRy = parseFloat(card.style.getPropertyValue('--tilt-ry'));
    expect(activeRx).toBeGreaterThan(1);
    expect(activeRy).toBeGreaterThan(1);

    dispatchOut();
    expect(card.dataset.tiltActive).toBeUndefined();
    expect(card.dataset.tiltSettling).toBe('1');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(card.dataset.tiltSettling).toBeUndefined();
    expect(card.style.getPropertyValue('--tilt-rx')).toBe('0deg');
    expect(card.style.getPropertyValue('--tilt-ry')).toBe('0deg');

    dispatchOver(100, 50);
    expect(card.style.getPropertyValue('--hover-tilt')).toBe(firstTilt);
  });
});
