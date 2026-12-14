import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Modal } from '@/components/ui/Modal';
import { DeferredDialog } from '@/components/ui/DeferredDialog';
import { ANIMATION_TOKENS } from '@/lib/designTokens';

type ModalHarnessProps = Omit<React.ComponentProps<typeof Modal>, 'children'> & {
  children?: React.ReactNode;
};

const ModalHarness = Modal as React.ComponentType<ModalHarnessProps>;

function DismissibleModalHarness({ onDismiss }: { onDismiss: () => void }) {
  const [isOpen, setIsOpen] = React.useState(true);

  return React.createElement(
    ModalHarness,
    {
      isOpen,
      onClose: () => {
        onDismiss();
        setIsOpen(false);
      },
      ariaLabel: 'Dismissible dialog',
    },
    React.createElement('button', null, 'Close'),
  );
}

vi.mock('react-dom', () => ({
  createPortal: (children: React.ReactNode) => children,
}));

vi.mock('@/lib/soundManager', () => ({
  soundManager: { play: vi.fn() },
}));

class FakeElement {
  focusCount = 0;
  dataset: Record<string, string> = {};

  constructor(
    readonly ownerDocument: FakeDocument,
    readonly name: string,
  ) {}

  focus() {
    this.focusCount += 1;
    this.ownerDocument.activeElement = this;
  }

  addEventListener() {}

  hasAttribute() {
    return false;
  }

  getAttribute() {
    return null;
  }
}

class FakeModalElement extends FakeElement {
  constructor(
    ownerDocument: FakeDocument,
    private readonly focusable: FakeElement[],
  ) {
    super(ownerDocument, 'modal');
  }

  querySelectorAll() {
    return this.focusable;
  }

  contains(element: unknown) {
    return element === this || this.focusable.includes(element as FakeElement);
  }
}

class FakeDocument {
  activeElement: FakeElement | null = null;
  body = { style: { overflow: '' } };
  private keydownListener: ((event: KeyboardEvent) => void) | null = null;

  addEventListener(type: string, listener: EventListenerOrEventListenerObject) {
    if (type === 'keydown') this.keydownListener = listener as (event: KeyboardEvent) => void;
  }

  removeEventListener(type: string, listener: EventListenerOrEventListenerObject) {
    if (type === 'keydown' && this.keydownListener === listener) this.keydownListener = null;
  }

  dispatchKey(key: string, shiftKey = false) {
    const preventDefault = vi.fn();
    this.keydownListener?.({ key, shiftKey, preventDefault } as unknown as KeyboardEvent);
    return preventDefault;
  }
}

const originalDocument = globalThis.document;
const originalHTMLElement = globalThis.HTMLElement;

beforeEach(() => {
  vi.useFakeTimers();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  Object.defineProperty(globalThis, 'document', { configurable: true, value: originalDocument });
  Object.defineProperty(globalThis, 'HTMLElement', { configurable: true, value: originalHTMLElement });
  delete (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT;
});

describe('Modal focus lifecycle', () => {
  it('lets visitors cancel a slow dialog without opening it when the download finishes', async () => {
    const download = Promise.withResolvers<{ default: React.FC<{ open: boolean }> }>();
    const load = vi.fn(() => download.promise);
    const Sheet = React.lazy(load);
    const cancel = vi.fn();
    const sheet = (open: boolean) => React.createElement(
      DeferredDialog,
      { open, label: 'the project', onCancel: cancel },
      React.createElement(Sheet, { open }),
    );
    let view!: TestRenderer.ReactTestRenderer;
    await act(async () => { view = TestRenderer.create(sheet(false)); });
    expect(load).not.toHaveBeenCalled();
    await act(async () => view.update(sheet(true)));
    expect(view.root.findByProps({ role: 'status' }).children.join('')).toContain('the project');
    await act(async () => view.root.findByType('button').props.onClick());
    expect(cancel).toHaveBeenCalledOnce();
    await act(async () => view.update(sheet(false)));
    await act(async () => download.resolve({ default: ({ open }) => open ? 'Open project' : null }));
    expect(view.toJSON()).toBeNull();
    await act(async () => view.update(sheet(true)));
    expect(view.toJSON()).toBe('Open project');
    await act(async () => view.unmount());
  });

  it('dismisses and unmounts on Escape before restoring opener focus', async () => {
    const documentMock = new FakeDocument();
    Object.defineProperty(globalThis, 'document', { configurable: true, value: documentMock });
    Object.defineProperty(globalThis, 'HTMLElement', { configurable: true, value: FakeElement });

    const opener = new FakeElement(documentMock, 'opener');
    const closeControl = new FakeElement(documentMock, 'close');
    const modalNode = new FakeModalElement(documentMock, [closeControl]);
    const onDismiss = vi.fn();
    documentMock.activeElement = opener;

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        React.createElement(DismissibleModalHarness, { onDismiss }),
        {
          createNodeMock: (element) => (
            (element.props as { role?: string }).role === 'dialog' ? modalNode : null
          ),
        },
      );
    });

    const renderedDialogs = () => renderer.root.findAll(
      (node) => node.type === 'div' && node.props.role === 'dialog',
    );

    expect(renderedDialogs()).toHaveLength(1);
    expect(documentMock.activeElement).toBe(closeControl);
    expect(documentMock.body.style.overflow).toBe('hidden');

    await act(async () => {
      documentMock.dispatchKey('Escape');
    });

    expect(onDismiss).toHaveBeenCalledOnce();
    expect(documentMock.activeElement).toBe(opener);
    expect(opener.focusCount).toBe(1);
    expect(documentMock.body.style.overflow).toBe('');
    expect(renderedDialogs()[0]?.props['data-presence-state']).toBe('exiting');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(ANIMATION_TOKENS.duration.normal * 1000);
    });

    expect(renderedDialogs()).toHaveLength(0);

    await act(async () => renderer.unmount());
  });

  it('preserves focus across parent rerenders while using the latest close callback', async () => {
    const documentMock = new FakeDocument();
    Object.defineProperty(globalThis, 'document', { configurable: true, value: documentMock });
    Object.defineProperty(globalThis, 'HTMLElement', { configurable: true, value: FakeElement });

    const opener = new FakeElement(documentMock, 'opener');
    const firstControl = new FakeElement(documentMock, 'first');
    const secondControl = new FakeElement(documentMock, 'second');
    const modalNode = new FakeModalElement(documentMock, [firstControl, secondControl]);
    const firstClose = vi.fn();
    const latestClose = vi.fn();
    documentMock.activeElement = opener;

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        React.createElement(ModalHarness, {
          isOpen: true,
          onClose: firstClose,
          ariaLabel: 'Test dialog',
        },
        React.createElement('button', null, 'First'),
        React.createElement('button', null, 'Second')),
        {
          createNodeMock: (element) => (
            (element.props as { role?: string }).role === 'dialog' ? modalNode : null
          ),
        },
      );
    });

    expect(documentMock.activeElement).toBe(firstControl);
    expect(firstControl.focusCount).toBe(1);

    secondControl.focus();
    await act(async () => {
      renderer.update(
        React.createElement(ModalHarness, {
          isOpen: true,
          onClose: latestClose,
          ariaLabel: 'Test dialog',
        },
        React.createElement('button', null, 'First'),
        React.createElement('button', null, 'Second')),
      );
    });

    expect(documentMock.activeElement).toBe(secondControl);
    expect(firstControl.focusCount).toBe(1);
    expect(opener.focusCount).toBe(0);

    const forwardWrap = documentMock.dispatchKey('Tab');
    expect(forwardWrap).toHaveBeenCalledOnce();
    expect(documentMock.activeElement).toBe(firstControl);

    const backwardWrap = documentMock.dispatchKey('Tab', true);
    expect(backwardWrap).toHaveBeenCalledOnce();
    expect(documentMock.activeElement).toBe(secondControl);

    documentMock.dispatchKey('Escape');
    expect(firstClose).not.toHaveBeenCalled();
    expect(latestClose).toHaveBeenCalledOnce();

    await act(async () => renderer.unmount());
    expect(documentMock.activeElement).toBe(opener);
    expect(documentMock.body.style.overflow).toBe('');
  });

  it('skips inert controls during Tab wrapping and locks the route scroll container', async () => {
    const scroller = { style: { overflow: 'auto' } };
    const documentMock = Object.assign(new FakeDocument(), {
      querySelector: (selector: string) => (selector === '[data-route-scroll-container]' ? scroller : null),
    });
    Object.defineProperty(globalThis, 'document', { configurable: true, value: documentMock });
    Object.defineProperty(globalThis, 'HTMLElement', { configurable: true, value: FakeElement });

    const opener = new FakeElement(documentMock, 'opener');
    const inertControl = Object.assign(new FakeElement(documentMock, 'inert-btn'), {
      closest: (selector: string) => (selector === '[inert]' ? {} : null),
    });
    const visibleControl = Object.assign(new FakeElement(documentMock, 'visible-btn'), {
      closest: () => null,
    });
    const modalNode = new FakeModalElement(documentMock, [inertControl, visibleControl]);
    documentMock.activeElement = opener;

    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        React.createElement(ModalHarness, {
          isOpen: true,
          onClose: vi.fn(),
          ariaLabel: 'Inert test dialog',
        }, React.createElement('button', null, 'Visible')),
        {
          createNodeMock: (element) => (
            (element.props as { role?: string }).role === 'dialog' ? modalNode : null
          ),
        },
      );
    });

    expect(documentMock.activeElement).toBe(visibleControl);
    expect(scroller.style.overflow).toBe('hidden');

    documentMock.dispatchKey('Tab');
    expect(documentMock.activeElement).toBe(visibleControl);

    await act(async () => renderer.unmount());
    expect(scroller.style.overflow).toBe('auto');
  });
});