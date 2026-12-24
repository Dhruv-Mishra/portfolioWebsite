import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useRoutePrefetch } from '@/hooks/useRoutePrefetch';

const prefetchMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ prefetch: prefetchMock }),
}));

describe('useRoutePrefetch', () => {
  let renderer: TestRenderer.ReactTestRenderer | undefined;
  let latest: ReturnType<typeof useRoutePrefetch>;
  let loadListeners: Array<() => void>;
  let idleCallbacks: Array<() => void>;

  function Harness({
    href = '/projects',
    active = false,
  }: {
    href?: string;
    active?: boolean;
  }) {
    latest = useRoutePrefetch(href, active);
    return null;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('navigator', { connection: { effectiveType: '4g', downlink: 10 } });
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
      setTimeout: (...args: Parameters<typeof setTimeout>) => globalThis.setTimeout(...args),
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
    latest.onPointerEnter({ pointerType: 'mouse' });
    expect(prefetchMock).toHaveBeenCalledTimes(1);
  });

  it('warms on hover but does not race navigation on touch', async () => {
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(Harness, { href: '/about' }));
    });

    latest.onPointerEnter({ pointerType: 'touch' });
    expect(prefetchMock).not.toHaveBeenCalled();
    latest.onPointerEnter({ pointerType: 'mouse' });
    expect(prefetchMock).toHaveBeenCalledTimes(1);
    expect(prefetchMock).toHaveBeenCalledWith('/about');
  });

  it('warms chat only after the page has been idle for a while, or at once on keyboard intent', async () => {
    vi.useFakeTimers();
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(Harness, { href: '/chat' }));
    });
    loadListeners[0]();
    expect(idleCallbacks).toHaveLength(0);
    vi.advanceTimersByTime(3000);
    expect(prefetchMock).not.toHaveBeenCalled();
    const focus = (keyboard: boolean) => latest.onFocus({
      currentTarget: { matches: (selector) => selector === ':focus-visible' && keyboard },
    });
    focus(false);
    expect(prefetchMock).not.toHaveBeenCalled();
    focus(true);
    expect(prefetchMock).toHaveBeenCalledExactlyOnceWith('/chat');
    vi.advanceTimersByTime(3000);
    expect(prefetchMock).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it.each([
    { effectiveType: '3g' },
    { effectiveType: '4g', downlink: 1.6 },
    { effectiveType: '4g', saveData: true },
  ])('does not warm pages on a constrained connection: %j', async (connection) => {
    vi.stubGlobal('navigator', { connection });
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(Harness, { href: '/projects' }));
    });
    expect(loadListeners).toHaveLength(0);
    latest.onPointerEnter({ pointerType: 'mouse' });
    expect(prefetchMock).not.toHaveBeenCalled();

  });

  it('does not prefetch the current page', async () => {
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(Harness, { href: '/about', active: true }));
    });
    expect(latest.prefetch).toBe(false);
    expect(loadListeners).toHaveLength(0);
    latest.onPointerEnter({ pointerType: 'mouse' });
    expect(prefetchMock).not.toHaveBeenCalled();
  });
});
