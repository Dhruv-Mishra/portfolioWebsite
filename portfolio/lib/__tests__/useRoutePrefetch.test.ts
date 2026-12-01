import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useRoutePrefetch } from '@/hooks/useRoutePrefetch';

const canWarmMock = vi.fn(() => true);

vi.mock('@/lib/networkHints', () => ({
  canWarmNoncriticalAssets: () => canWarmMock(),
}));

describe('useRoutePrefetch', () => {
  let renderer: TestRenderer.ReactTestRenderer | undefined;
  let latest: ReturnType<typeof useRoutePrefetch>;
  let loadListeners: Array<() => void>;
  let idleCallbacks: Array<() => void>;

  function Harness({ active = false }: { active?: boolean }) {
    latest = useRoutePrefetch(active);
    return null;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    canWarmMock.mockReturnValue(true);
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

  it('defers background prefetch until after window load and idle', async () => {
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(Harness));
    });

    expect(latest.prefetch).toBe(false);
    expect(loadListeners).toHaveLength(1);
    expect(idleCallbacks).toHaveLength(0);

    await act(async () => {
      loadListeners[0]?.();
    });
    expect(latest.prefetch).toBe(false);
    expect(idleCallbacks).toHaveLength(1);

    await act(async () => {
      idleCallbacks[0]?.();
    });
    expect(latest.prefetch).toBeNull();
  });

  it('enables prefetch immediately on hover, touch, or focus intent even before load', async () => {
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(Harness));
    });

    expect(latest.prefetch).toBe(false);
    await act(async () => {
      latest.onMouseEnter();
    });
    expect(latest.prefetch).toBeNull();
  });

  it('never prefetches the active route and respects Save-Data for background warmup', async () => {
    canWarmMock.mockReturnValue(false);
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(Harness));
    });
    expect(latest.prefetch).toBe(false);
    expect(loadListeners).toHaveLength(0);
    await act(async () => {
      latest.onFocus();
    });
    expect(latest.prefetch).toBeNull();

    await act(async () => renderer?.unmount());
    canWarmMock.mockReturnValue(true);
    await act(async () => {
      renderer = TestRenderer.create(React.createElement(Harness, { active: true }));
    });
    expect(latest.prefetch).toBe(false);
    expect(loadListeners).toHaveLength(0);
    await act(async () => {
      latest.onTouchStart();
    });
    expect(latest.prefetch).toBe(false);
  });
});
