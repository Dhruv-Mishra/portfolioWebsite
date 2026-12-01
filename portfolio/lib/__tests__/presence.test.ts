import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Presence, usePresence } from '@/components/ui/Presence';

const renderers: TestRenderer.ReactTestRenderer[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
});

afterEach(async () => {
  for (const renderer of renderers.splice(0)) {
    await act(async () => renderer.unmount());
  }
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function render(element: React.ReactElement) {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(element);
  });
  renderers.push(renderer);
  return renderer;
}

describe('Presence & usePresence', () => {
  it('flips isPresent to false on removal, waits for safeToRemove, and invokes onExitComplete', async () => {
    let latestSafeToRemove: (() => void) | null = null;
    const states: boolean[] = [];

    function ControlledChild({ label }: { label: string }) {
      const [isPresent, safeToRemove] = usePresence();
      states.push(isPresent);
      latestSafeToRemove = safeToRemove;
      return React.createElement('div', { 'data-label': label, 'data-present': String(isPresent) });
    }

    const onExitComplete = vi.fn();
    const view = await render(
      React.createElement(
        Presence,
        { exitDurationMs: 500, onExitComplete },
        React.createElement(ControlledChild, { key: 'a', label: 'A' }),
      ),
    );

    expect(view.root.findByProps({ 'data-label': 'A' }).props['data-present']).toBe('true');

    await act(async () => {
      view.update(React.createElement(Presence, { exitDurationMs: 500, onExitComplete }, null));
    });

    expect(view.root.findByProps({ 'data-label': 'A' }).props['data-present']).toBe('false');
    expect(onExitComplete).not.toHaveBeenCalled();

    await act(async () => {
      latestSafeToRemove?.();
    });

    expect(view.root.findAllByProps({ 'data-label': 'A' })).toHaveLength(0);
    expect(onExitComplete).toHaveBeenCalledOnce();
    expect(states).toContain(false);
  });

  it('waits for all nested usePresence consumers before unmounting', async () => {
    let parentRelease: (() => void) | null = null;
    let nestedRelease: (() => void) | null = null;

    function Nested() {
      const [isPresent, safeToRemove] = usePresence();
      nestedRelease = safeToRemove;
      return React.createElement('span', { 'data-nested': String(isPresent) });
    }

    function Parent() {
      const [isPresent, safeToRemove] = usePresence();
      parentRelease = safeToRemove;
      return React.createElement('div', { 'data-parent': String(isPresent) }, React.createElement(Nested));
    }

    const view = await render(
      React.createElement(Presence, { exitDurationMs: 600 }, React.createElement(Parent, { key: 'modal' })),
    );

    await act(async () => {
      view.update(React.createElement(Presence, { exitDurationMs: 600 }, null));
    });

    await act(async () => {
      parentRelease?.();
    });
    expect(view.root.findAllByProps({ 'data-parent': 'false' })).toHaveLength(1);

    await act(async () => {
      nestedRelease?.();
    });
    expect(view.root.findAllByProps({ 'data-parent': 'false' })).toHaveLength(0);
  });

  it('unmounts via safety timeout if safeToRemove is never called', async () => {
    function StuckChild() {
      const [isPresent] = usePresence();
      return React.createElement('div', { 'data-stuck': String(isPresent) });
    }

    const onExitComplete = vi.fn();
    const view = await render(
      React.createElement(
        Presence,
        { exitDurationMs: 150, onExitComplete },
        React.createElement(StuckChild, { key: 'stuck' }),
      ),
    );

    await act(async () => {
      view.update(React.createElement(Presence, { exitDurationMs: 150, onExitComplete }, null));
    });
    expect(view.root.findAllByProps({ 'data-stuck': 'false' })).toHaveLength(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(150);
    });
    expect(view.root.findAllByProps({ 'data-stuck': 'false' })).toHaveLength(0);
    expect(onExitComplete).toHaveBeenCalledOnce();
  });

  it('defers mounting incoming child until exiting child finishes in mode="wait"', async () => {
    let releaseFirst: (() => void) | null = null;

    function Step({ id }: { id: string }) {
      const [isPresent, safeToRemove] = usePresence();
      if (id === 'first') releaseFirst = safeToRemove;
      return React.createElement('div', { 'data-step': id, 'data-present': String(isPresent) });
    }

    const view = await render(
      React.createElement(
        Presence,
        { mode: 'wait', exitDurationMs: 400 },
        React.createElement(Step, { key: 'first', id: 'first' }),
      ),
    );

    await act(async () => {
      view.update(
        React.createElement(
          Presence,
          { mode: 'wait', exitDurationMs: 400 },
          React.createElement(Step, { key: 'second', id: 'second' }),
        ),
      );
    });

    expect(view.root.findByProps({ 'data-step': 'first' }).props['data-present']).toBe('false');
    expect(view.root.findAllByProps({ 'data-step': 'second' })).toHaveLength(0);

    await act(async () => {
      releaseFirst?.();
    });

    expect(view.root.findAllByProps({ 'data-step': 'first' })).toHaveLength(0);
    expect(view.root.findByProps({ 'data-step': 'second' }).props['data-present']).toBe('true');
  });

  it('returns [true, noop] when usePresence is called outside Presence', async () => {
    let result: [boolean, () => void] | null = null;
    function Standalone() {
      result = usePresence();
      return React.createElement('div');
    }
    await render(React.createElement(Standalone));
    expect(result?.[0]).toBe(true);
    expect(() => result?.[1]()).not.toThrow();
  });
});
