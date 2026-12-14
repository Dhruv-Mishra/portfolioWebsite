"use client";

import { Suspense, useState, type PropsWithChildren } from 'react';
import { ErrorBoundary } from '@/components/ErrorBoundary';

interface DialogRequest {
  open: boolean;
  label: string;
  onCancel: () => void;
}

function show(dialog: HTMLDialogElement | null) {
  if (!dialog) return;
  dialog.showModal();
  return () => dialog.close();
}

export function DialogStatus({ open, label, onCancel, failed }: DialogRequest & { failed?: boolean }) {
  if (!open) return null;
  return (
    <dialog
      ref={show}
      aria-label={label}
      onCancel={onCancel}
      className="m-auto max-w-[min(20rem,90vw)] -rotate-1 border border-[var(--c-ink-muted)] bg-paper px-5 py-3 text-center font-hand text-lg text-[var(--c-ink)] shadow-sticker backdrop:bg-black/30"
    >
      <p role={failed ? 'alert' : 'status'}>
        {failed ? `Could not load ${label}. Reload the page to try again.` : `Opening ${label}...`}
      </p>
      <button type="button" onClick={onCancel} className="focus-ring min-h-11 px-3 underline underline-offset-4">
        {failed ? 'Close' : 'Cancel'}
      </button>
    </dialog>
  );
}

/** Load on first open, then leave the child mounted for its normal exit animation and focus restoration. */
export function DeferredDialog({ children, ...request }: PropsWithChildren<DialogRequest>) {
  const [requested, setRequested] = useState(request.open);
  if (!requested) {
    if (!request.open) return null;
    setRequested(true);
  }
  return (
    <ErrorBoundary fallback={<DialogStatus {...request} failed />}>
      <Suspense fallback={<DialogStatus {...request} />}>{children}</Suspense>
    </ErrorBoundary>
  );
}
