import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useRoutePrefetch, type RoutePrefetchOptions } from '@/hooks/useRoutePrefetch';

const canWarmMock = vi.fn(() => true);
const canWarmCoreMock = vi.fn(() => true);
const prefetchMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ prefetch: prefetchMock }),
}));

vi.mock('@/lib/networkHints', () => ({
  canWarmNoncriticalAssets: () => canWarmMock(),
  canWarmCoreRoutes: () => canWarmCoreMock(),
}));

describe('useRoutePrefetch', () => {
  let renderer: TestRenderer.ReactTestRenderer | undefined;
  let latest: ReturnType<typeof useRoutePrefetch>;
  let loadListeners: Array<() => void>;
  let idleCallbacks: Array<() => void>;

  function Harness({
    href = '/projects',
    active = false,
    options,
  }: {
    href?: string;
    active?: boolean;
    options?: RoutePrefetchOptions;
  }) {
    latest = useRoutePrefetch(href, active, options);
    return null;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    canWarmMock.mockReturnValue(true);
    canWarmCoreMock.mockReturnValue(true);
    loadListeners = [];
    idleCallbacks = [];
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('document', { readyState: 'interactive' });
    vi.stubGlobal('window', {
      addEventListener: (name: string, cb: () => void) => {
        if (name === 'load') loadListeners.push(cb);
      },
      removeEventListener: (name: string, cb: () => void) => {
        if (name === 'load') loadListeners = loadListeners.filter((fn) => fn !== cb);
      },
      requestIdleCallback: (cb: () => void) => {
        idleCallbacks.push(cb);
        return idleCallbacks.length;
      },
      cancelIdleCallback: vi.fn(),
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    });
  });

  afterEach(async () => {
    await act(async () => renderer?.unmount());
    renderer = undefined;
    vi.unstubAllGlobals();
  });

  it('defers background prefetch until after window load and idle, then prefetches once', async () => {
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(Harness, { href: '/projects' }));
    });

    expect(latest.prefetch).toBe(false);
    expect(prefetchMock).not.toHaveBeenCalled();
    expect(loadListeners).toHaveLength(1);
    expect(idleCallbacks).toHaveLength(0);

    await act(async () => {
      loadListeners[0]?.();
    });
    expect(prefetchMock).not.toHaveBeenCalled();
    expect(idleCallbacks).toHaveLength(1);

    await act(async () => {
      idleCallbacks[0]?.();
    });
    expect(prefetchMock).toHaveBeenCalledTimes(1);
    expect(prefetchMock).toHaveBeenCalledWith('/projects');

    // Subsequent pointer/hover events do not duplicate prefetch calls.
    latest.onPointerDown();
    latest.onMouseEnter();
    expect(prefetchMock).toHaveBeenCalledTimes(1);
  });

  it('prefetches synchronously on pointerdown, hover, or focus before load', async () => {
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(Harness, { href: '/about' }));
    });

    expect(prefetchMock).not.toHaveBeenCalled();
    latest.onPointerDown();
    expect(prefetchMock).toHaveBeenCalledTimes(1);
    expect(prefetchMock).toHaveBeenCalledWith('/about');
  });

  it('never prefetches the active route and respects network gates for background warmup', async () => {
    canWarmMock.mockReturnValue(false);
    canWarmCoreMock.mockReturnValue(false);
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(Harness, { href: '/chat' }));
    });
    expect(latest.prefetch).toBe(false);
    expect(loadListeners).toHaveLength(0);
    latest.onFocus();
    expect(prefetchMock).toHaveBeenCalledTimes(1);
    expect(prefetchMock).toHaveBeenCalledWith('/chat');

    await act(async () => renderer?.unmount());
    prefetchMock.mockClear();
    canWarmCoreMock.mockReturnValue(true);
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(Harness, { href: '/projects', options: { warmOn3g: true } }));
    });
    expect(loadListeners).toHaveLength(1);

    await act(async () => renderer?.unmount());
    prefetchMock.mockClear();
    canWarmMock.mockReturnValue(true);
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(Harness, { href: '/about', active: true }));
    });
    expect(latest.prefetch).toBe(false);
    expect(loadListeners).toHaveLength(0);
    latest.onPointerDown();
    expect(prefetchMock).not.toHaveBeenCalled();
  });
});
