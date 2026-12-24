"use client";

import { X } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useEffectiveReducedMotion } from '@/hooks/useEffectiveReducedMotion';
import { release, reset, secure, shownFastener } from '@/lib/fasteners';
import { boxOf, flip, fly, rotationOf, type Flight, type FlightOptions } from '@/lib/flight';
import { useAppHaptics } from '@/lib/haptics';
import { moveFocus } from '@/lib/quietFocus';
import { soundManager } from '@/lib/soundManager';
import './flyout.css';

type Phase = 'idle' | 'opening' | 'open' | 'closing';

const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

const noteIn = (slot: HTMLElement | undefined) => slot?.querySelector<HTMLElement>('[data-flyout-note]') ?? null;

/**
 * Opens a note from a wall (the pin board, the photo line) into a reading sheet in the top layer. Its pin, tape or
 * peg lets go, the note flies to the middle of the screen, and closing flies it home and fastens it again. With
 * `turnsOver` it flips on the way, and the sheet is its back. Each slot holds a `[data-flyout-note]`, a `[data-flyout-open]` control and any `[data-fastener]`. Reduced
 * motion fades instead.
 */
export function useFlyout({ turnsOver = false } = {}) {
  const [openId, setOpenId] = useState<string | null>(null);
  const phaseRef = useRef<Phase>('idle');
  const flightRef = useRef<Flight | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const slots = useRef(new Map<string, HTMLElement>());
  const reducedMotion = useEffectiveReducedMotion();
  const preferred = reducedMotion ? 'fade' : 'fly';
  // A note closes the way it opened, even if the preference changes while it is out.
  const [mode, setMode] = useState(preferred);
  const { closePanel, openPanel, tap } = useAppHaptics();
  const travel = useCallback((options: FlightOptions) => (turnsOver ? flip(options) : fly(options)), [turnsOver]);

  const slotRef = useCallback((id: string) => (node: HTMLElement | null) => {
    if (node) slots.current.set(id, node);
    else slots.current.delete(id);
  }, []);

  const open = useCallback((id: string) => {
    if (phaseRef.current !== 'idle') return;
    phaseRef.current = 'opening';
    tap();
    setMode(preferred);
    setOpenId(id);
  }, [preferred, tap]);

  // The sheet is rendered by now; show it in the top layer and fly it out of its note.
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const sheet = sheetRef.current;
    const content = contentRef.current;
    const note = openId ? noteIn(slots.current.get(openId)) : null;
    if (!openId || !dialog || !sheet || !content || !note || phaseRef.current !== 'opening') return;
    dialog.showModal();
    // The dialog focused its first control; keep that quiet for a tap or a click.
    if (document.activeElement instanceof HTMLElement && dialog.contains(document.activeElement)) moveFocus(document.activeElement);
    dialog.dataset.state = 'open';
    openPanel();
    phaseRef.current = 'open';
    const cue = turnsOver ? 'card-flip' : 'modal-open';
    if (mode === 'fade') {
      soundManager.play(cue);
      return;
    }
    const delay = release(shownFastener(slots.current.get(openId)), note);
    soundManager.play(cue, delay);
    const flight = travel({ sheet, face: note, from: boxOf(note, rotationOf(note, 0)), content, delay, onLaunch: () => { note.dataset.away = ''; } });
    flightRef.current = flight;
    void flight.finished.then(() => {
      if (flightRef.current !== flight) return;
      flight.cleanup();
      flightRef.current = null;
    });
  }, [openId, mode, openPanel, travel, turnsOver]);

  const close = useCallback(async () => {
    const dialog = dialogRef.current;
    const sheet = sheetRef.current;
    const content = contentRef.current;
    const slot = openId ? slots.current.get(openId) : undefined;
    const note = noteIn(slot);
    if (!dialog || !sheet || !content || !slot || !note || phaseRef.current !== 'open') return;
    phaseRef.current = 'closing';
    flightRef.current?.cleanup();
    flightRef.current = null;
    dialog.dataset.state = 'closing';
    soundManager.play(turnsOver ? 'card-flip' : 'modal-close');
    closePanel();
    if (mode === 'fade') {
      if (!reducedMotion) await wait(160);
      dialog.close();
    } else {
      const flight = travel({ sheet, face: note, from: boxOf(note, rotationOf(note, 0)), content, back: true });
      await flight.finished;
      dialog.close();
      flight.cleanup();
    }
    delete note.dataset.away;
    moveFocus(slot.querySelector<HTMLElement>('[data-flyout-open]'));
    setOpenId(null);
    phaseRef.current = 'idle';
    const fastener = shownFastener(slot);
    if (fastener?.dataset.off !== undefined) {
      await secure(fastener, note);
      tap();
    }
  }, [openId, mode, reducedMotion, closePanel, tap, travel, turnsOver]);

  // A forced close (a second Escape, a same-page link, navigation) skips the flight; put the wall back as it was.
  const onClose = useCallback(() => {
    if (dialogRef.current?.open || phaseRef.current === 'closing' || !openId) return;
    flightRef.current?.cleanup();
    flightRef.current = null;
    const slot = slots.current.get(openId);
    const note = noteIn(slot);
    if (note) delete note.dataset.away;
    slot?.querySelectorAll<HTMLElement>('[data-fastener]').forEach(reset);
    phaseRef.current = 'idle';
    setOpenId(null);
  }, [openId]);

  useEffect(() => () => {
    if (dialogRef.current?.open) dialogRef.current.close();
  }, []);

  return { openId, open, close: () => void close(), onClose, slotRef, mode, dialogRef, sheetRef, contentRef };
}

interface FlyoutDialogProps {
  dialogRef: RefObject<HTMLDialogElement | null>;
  mode: string;
  labelledBy?: string;
  /** Flies the note home (backdrop click, Escape). */
  onDismiss: () => void;
  /** The dialog closed by any route; resets the wall if the flight was skipped. */
  onClose: () => void;
  children: ReactNode;
}

/** The top-layer dialog the sheet flies into. Same-page links and voice launchers inside it put the note away first. */
export function FlyoutDialog({ dialogRef, mode, labelledBy, onDismiss, onClose, children }: FlyoutDialogProps) {
  return (
    <dialog
      ref={dialogRef}
      className="flyout"
      data-mode={mode}
      aria-labelledby={labelledBy}
      onCancel={(event) => {
        event.preventDefault();
        onDismiss();
      }}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onDismiss();
          return;
        }
        // The dialog makes the page inert, so a link to elsewhere on it, or a voice call, needs the page back now.
        if ((event.target as Element).closest('a[href^="#"], [data-voice-launcher]')) event.currentTarget.close();
      }}
    >
      {children}
    </dialog>
  );
}

export function FlyoutClose({ onClose, label }: { onClose: () => void; label: string }) {
  return (
    <button type="button" className="flyout-close focus-ring" onClick={onClose} aria-label={label}>
      <X aria-hidden="true" />
    </button>
  );
}