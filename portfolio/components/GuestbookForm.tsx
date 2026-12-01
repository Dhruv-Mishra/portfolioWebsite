"use client";

import { useState, useCallback, useMemo, useRef, useEffect, type FormEvent, type PointerEvent } from 'react';
import { Pin, AlertTriangle, Undo2, Trash2, ChevronDown } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { cn } from '@/lib/utils';
import { useAppHaptics } from '@/lib/haptics';
import { soundManager } from '@/lib/soundManager';
import { Presence, usePresence } from '@/components/ui/Presence';
import { TapeStrip } from '@/components/ui/TapeStrip';
import { MicButton } from '@/components/ui/MicButton';
import { VoiceBackendToggle } from '@/components/ui/VoiceBackendToggle';
import { ClearButton } from '@/components/ui/ClearButton';
import { useVoiceInput } from '@/hooks/useVoiceInput';
import { ListeningOverlay } from '@/components/ui/ListeningOverlay';
import { useVoiceBackendPref } from '@/lib/voiceBackendPref';
import { addPendingGuestbookEntry } from '@/lib/guestbookPending';
import { appendUserAction } from '@/lib/userActionJournal';
import { unlockSticker } from '@/hooks/useStickers';
import {
  GUESTBOOK_ANIMATION,
  GUESTBOOK_LIMITS,
  Z_INDEX,
} from '@/lib/designTokens';
import type {
  GuestbookErrorResponse,
  GuestbookSubmitResponse,
} from '@/lib/guestbook';
import {
  GUESTBOOK_SKETCH_PALETTE,
  MAX_SKETCH_STROKES,
  SKETCH_HEIGHT,
  SKETCH_WIDTH,
  encodeGuestbookSketch,
  simplifyPoints,
  type GuestbookSketchColor,
  type GuestbookSketchPoint,
  type GuestbookSketchStroke,
} from '@/lib/guestbookSketch';
import {
  SUBMIT_GUESTBOOK_EVENT,
  attachSiteActionResult,
  registerSiteActionHost,
  type SubmitGuestbookEventDetail,
} from '@/lib/siteActionEvents';

/** Lined-notebook textarea style — hoisted to avoid per-render allocation. */
const TEXTAREA_LINED_STYLE = {
  backgroundImage: 'repeating-linear-gradient(transparent, transparent 23px, var(--c-grid) 23px, var(--c-grid) 24px)',
  backgroundAttachment: 'local',
  backgroundPosition: '0 26px',
  lineHeight: '24px',
  paddingTop: '26px',
} as const;

/** Tactile dot-grid drawing pad style — hoisted to avoid per-render allocation. */
const SKETCH_PAD_STYLE = {
  touchAction: 'none',
  backgroundImage: 'radial-gradient(circle, color-mix(in srgb, var(--c-ink) 14%, transparent) 0.75px, transparent 0.75px)',
  backgroundSize: '12px 12px',
} as const;

type FormState = 'idle' | 'submitting' | 'flying' | 'error';

function GuestbookSuccessToast() {
  const [isPresent] = usePresence();
  return (
    <div
      role="status"
      aria-live="polite"
      data-presence-state={isPresent ? 'entered' : 'exiting'}
      style={{ zIndex: Z_INDEX.nav }}
      className={cn(
        'fixed top-4 right-4 md:top-6 md:right-6',
        'max-w-[220px] p-3 pt-4',
        'bg-note-paper',
        'font-hand text-sm text-[var(--c-ink)] shadow-md',
        'border border-orange-300/30',
        'presence-guestbook-toast',
      )}
    >
      <TapeStrip size="sm" />
      pinned! pending Dhruv&apos;s review ✎
    </div>
  );
}

export default function GuestbookForm() {
  const router = useRouter();
  const { submit, success, warning } = useAppHaptics();

  const [message, setMessage] = useState('');
  const [name, setName] = useState('');
  const [website, setWebsite] = useState(''); // honeypot — real humans leave this blank
  const [sketchOpen, setSketchOpen] = useState(false);
  const [sketchColor, setSketchColor] = useState<GuestbookSketchColor>(0);
  const [sketchStrokes, setSketchStrokes] = useState<GuestbookSketchStroke[]>([]);
  const [activeStroke, setActiveStroke] = useState<GuestbookSketchStroke | null>(null);
  const encodedSketch = useMemo(() => encodeGuestbookSketch(sketchStrokes), [sketchStrokes]);
  const [state, setState] = useState<FormState>('idle');
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [inlineError, setInlineError] = useState<{ field: 'message' | 'name'; message: string } | null>(null);
  const [showToast, setShowToast] = useState(false);
  const [formKey, setFormKey] = useState(0); // bump → remount form after success animation

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const sketchSvgRef = useRef<SVGSVGElement>(null);
  const activeStrokeRef = useRef<GuestbookSketchStroke | null>(null);
  const { pref: voicePref, setPref: setVoicePref } = useVoiceBackendPref();
  const speech = useVoiceInput({ backend: voicePref });
  const baseMessageRef = useRef('');
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const flyingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Cleanup timers on unmount.
  useEffect(() => () => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    if (flyingTimerRef.current) clearTimeout(flyingTimerRef.current);
  }, []);

  // Auto-grow textarea up to max-h.
  const handleMessageChange = useCallback((e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const next = e.target.value.slice(0, GUESTBOOK_LIMITS.maxMessageLength);
    setMessage(next);
    if (inlineError?.field === 'message') setInlineError(null);
    const ta = textareaRef.current;
    if (ta) {
      ta.style.height = 'auto';
      ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`;
    }
  }, [inlineError]);

  const handleNameChange = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    setName(e.target.value.slice(0, GUESTBOOK_LIMITS.maxNameLength));
    if (inlineError?.field === 'name') setInlineError(null);
  }, [inlineError]);

  // Live-merge speech transcript into the message field while listening.
  useEffect(() => {
    if (!speech.isListening && !speech.transcript && !speech.interimTranscript) return;
    const spoken = (speech.transcript + (speech.interimTranscript ? ' ' + speech.interimTranscript : '')).trim();
    if (!spoken) return;
    const merged = (baseMessageRef.current
      ? baseMessageRef.current.replace(/\s+$/, '') + ' ' + spoken
      : spoken
    ).slice(0, GUESTBOOK_LIMITS.maxMessageLength);
    setMessage(merged);
    if (inlineError?.field === 'message') setInlineError(null);
    const ta = textareaRef.current;
    if (ta) {
      ta.style.height = 'auto';
      ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`;
    }
  }, [speech.transcript, speech.interimTranscript, speech.isListening, inlineError]);

  const handleMicToggle = useCallback(() => {
    if (speech.isListening) {
      speech.stop();
      return;
    }
    if (speech.requiresLocalTranscription) {
      setVoicePref('whisper');
    }
    baseMessageRef.current = message;
    speech.reset();
    speech.start();
  }, [message, setVoicePref, speech]);

  const getSketchPoint = useCallback((e: PointerEvent<SVGSVGElement>): GuestbookSketchPoint | null => {
    const svg = sketchSvgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const x = Math.max(0, Math.min(SKETCH_WIDTH, ((e.clientX - rect.left) / rect.width) * SKETCH_WIDTH));
    const y = Math.max(0, Math.min(SKETCH_HEIGHT, ((e.clientY - rect.top) / rect.height) * SKETCH_HEIGHT));
    return { x, y };
  }, []);

  const commitActiveSketchStroke = useCallback(() => {
    const current = activeStrokeRef.current;
    if (!current) return;
    activeStrokeRef.current = null;
    setActiveStroke(null);

    if (current.points.length < 2) return;
    let travel = 0;
    for (let i = 1; i < current.points.length; i += 1) {
      travel += Math.hypot(
        current.points[i].x - current.points[i - 1].x,
        current.points[i].y - current.points[i - 1].y,
      );
    }
    if (travel < 1.5) return;

    const simplified = simplifyPoints(current.points);
    if (simplified.length < 2) return;

    setSketchStrokes((prev) => {
      if (prev.length >= MAX_SKETCH_STROKES) return prev;
      return [...prev, { color: current.color, points: simplified }];
    });
  }, []);

  const handleSketchPointerDown = useCallback((e: PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    if (state === 'submitting' || state === 'flying') return;
    if (sketchStrokes.length >= MAX_SKETCH_STROKES) return;
    const pt = getSketchPoint(e);
    if (!pt) return;
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // Synthetic or detached pointer events may reject capture.
    }
    const next: GuestbookSketchStroke = { color: sketchColor, points: [pt] };
    activeStrokeRef.current = next;
    setActiveStroke(next);
  }, [getSketchPoint, sketchColor, sketchStrokes.length, state]);

  const handleSketchPointerMove = useCallback((e: PointerEvent<SVGSVGElement>) => {
    const current = activeStrokeRef.current;
    if (!current) return;
    if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
      commitActiveSketchStroke();
      return;
    }
    e.preventDefault();
    const pt = getSketchPoint(e);
    if (!pt) return;
    const last = current.points[current.points.length - 1];
    if (Math.hypot(pt.x - last.x, pt.y - last.y) < 0.8) return;
    const next: GuestbookSketchStroke = {
      color: current.color,
      points: [...current.points, pt],
    };
    activeStrokeRef.current = next;
    setActiveStroke(next);
  }, [commitActiveSketchStroke, getSketchPoint]);

  const handleSketchUndo = useCallback(() => {
    setSketchStrokes((prev) => (prev.length === 0 ? prev : prev.slice(0, -1)));
  }, []);

  const handleSketchClear = useCallback(() => {
    activeStrokeRef.current = null;
    setActiveStroke(null);
    setSketchStrokes([]);
  }, []);

  const handleSubmit = useCallback(async (
    e?: FormEvent<HTMLFormElement>,
    overrides?: { message?: string; name?: string },
  ) => {
    if (e) e.preventDefault();
    if (state === 'submitting' || state === 'flying') return false;

    const trimmedMessage = (overrides?.message ?? message).trim();
    if (!trimmedMessage || trimmedMessage.length < GUESTBOOK_LIMITS.minMessageLength) {
      warning();
      setInlineError({ field: 'message', message: `Add at least ${GUESTBOOK_LIMITS.minMessageLength} characters before pinning.` });
      textareaRef.current?.focus();
      return false;
    }

    const trimmedName = (overrides?.name ?? name).trim();
    if (trimmedName && trimmedName.length < GUESTBOOK_LIMITS.minNameLength) {
      warning();
      setInlineError({ field: 'name', message: `Use at least ${GUESTBOOK_LIMITS.minNameLength} characters for your name, or leave it blank.` });
      nameRef.current?.focus();
      return false;
    }

    speech.reset();
    submit();
    setState('submitting');
    setErrorMsg('');
    setInlineError(null);

    const sketchPayload = encodedSketch || undefined;

    try {
      const res = await fetch('/api/guestbook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: trimmedMessage,
          name: trimmedName || undefined,
          sketch: sketchPayload,
          website,
        }),
      });

      const data = (await res.json().catch(() => ({} as Partial<GuestbookSubmitResponse & GuestbookErrorResponse>))) as Partial<GuestbookSubmitResponse & GuestbookErrorResponse>;

      if (!res.ok) {
        const copy = res.status === 429
          ? (data.error ?? 'Whoa, let Dhruv catch up. Try again in a bit.')
          : (data.error ?? 'the pin fell out — try again ~');
        warning();
        setState('error');
        setErrorMsg(copy);
        return false;
      }

      // Fly-to-wall animation, then toast, then fresh form.
      success();
      soundManager.play('guestbook-submit');
      appendUserAction({ kind: 'guestbook.submit' });
      addPendingGuestbookEntry({ message: trimmedMessage, name: trimmedName, sketch: sketchPayload });
      setState('flying');
      setShowToast(true);

      // Unlock sticker directly — store handles dedupe and toast queue.
      try {
        unlockSticker('signed-guestbook');
      } catch { /* no-op for non-browser paths */ }

      // Refresh server component so the new entry appears (after moderation → approval).
      router.refresh();

      // After the fly animation, reset form state and remount with fade-in.
      flyingTimerRef.current = setTimeout(() => {
        setMessage('');
        setName('');
        setWebsite('');
        activeStrokeRef.current = null;
        setActiveStroke(null);
        setSketchStrokes([]);
        setSketchOpen(false);
        setState('idle');
        setFormKey((k) => k + 1);
      }, Math.round(GUESTBOOK_ANIMATION.flyToWall.duration * 1000));

      // Auto-dismiss toast.
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => {
        setShowToast(false);
      }, GUESTBOOK_ANIMATION.toastAutoDismissMs);
      return true;
    } catch {
      warning();
      setState('error');
      setErrorMsg('the pin fell out — try again ~');
      return false;
    }
  }, [state, message, name, website, encodedSketch, speech, submit, success, warning, router]);

  useEffect(() => {
    const handler = (raw: Event) => {
      const event = raw as CustomEvent<SubmitGuestbookEventDetail>;
      const nextMessage = event.detail?.message?.trim();
      if (!nextMessage) return;
      if (state === 'submitting' || state === 'flying') {
        attachSiteActionResult(event, {
          ok: false,
          spokenText: 'The guestbook is busy pinning the current note.',
          errorCode: 'guestbook-busy',
        });
        return;
      }
      const nextName = event.detail?.name?.trim();
      const pinnedMessage = nextMessage.slice(0, GUESTBOOK_LIMITS.maxMessageLength);
      const pinnedName = nextName ? nextName.slice(0, GUESTBOOK_LIMITS.maxNameLength) : undefined;
      setMessage(pinnedMessage);
      if (pinnedName) {
        setName(pinnedName);
      }
      attachSiteActionResult(event, handleSubmit(undefined, {
        message: pinnedMessage,
        name: pinnedName,
      }).then((accepted) => (
        accepted
          ? { ok: true, spokenText: 'Pinning that note.', data: { accepted: true } }
          : { ok: false, spokenText: 'The guestbook is not open right now.', errorCode: 'guestbook-unavailable' }
      )));
    };
    const unregister = registerSiteActionHost('guestbook');
    window.addEventListener(SUBMIT_GUESTBOOK_EVENT, handler);
    return () => {
      unregister();
      window.removeEventListener(SUBMIT_GUESTBOOK_EVENT, handler);
    };
  }, [handleSubmit, state]);

  const charCount = message.length;
  const charCountDanger = charCount > 280;
  const isDisabled = state === 'submitting' || state === 'flying';

  return (
    <div className="relative max-w-md md:max-w-lg mx-auto">
      <form
        key={formKey}
        onSubmit={handleSubmit}
        className={cn(
          'note-material relative -rotate-1 shadow-md',
          'p-5 pt-7 md:p-6 md:pt-9 pb-9 md:pb-10',
          'border border-yellow-300/40 dark:border-yellow-400/20',
          'font-hand text-[var(--c-ink)]',
          // The first form is on the page from the first paint; only a fresh one after signing pops in.
          formKey > 0 && state !== 'flying' && 'guestbook-form-refresh',
          state === 'flying' && 'guestbook-form-flying',
        )}
        aria-label="Sign the guestbook"
        noValidate
      >
          <TapeStrip size="md" />

          {/* Message textarea */}
          <div className="relative min-h-[96px]">
            <textarea
              ref={textareaRef}
              id="guestbook-message"
              name="message"
              value={message}
              onChange={handleMessageChange}
              placeholder="Leave a note on the wall ~"
              rows={3}
              maxLength={GUESTBOOK_LIMITS.maxMessageLength}
              disabled={isDisabled || speech.isListening || speech.isTranscribing}
              aria-label="Your guestbook message"
              data-voice-field="guestbook-message"
              aria-invalid={inlineError?.field === 'message' ? 'true' : undefined}
              aria-describedby={inlineError?.field === 'message' ? 'guestbook-inline-error' : undefined}
              className={cn(
                'w-full bg-transparent resize-none',
                'font-hand text-[var(--c-ink)] text-base md:text-lg',
                'placeholder:text-[var(--c-ink)]/35',
                'focus:outline-none focus-visible:outline-none',
                'max-h-[160px] overflow-y-auto',
                'disabled:opacity-60',
                (speech.isListening || speech.isTranscribing) && 'invisible',
              )}
              style={TEXTAREA_LINED_STYLE}
            />

            {/* Character counter — hidden during recording so the surface stays clean */}
            {!speech.isListening && !speech.isTranscribing && (
              <span
                aria-live="polite"
                className={cn(
                  'absolute bottom-2 right-4 font-code text-[10px]',
                  charCountDanger ? 'text-rose-500 opacity-80' : 'opacity-40',
                )}
              >
                {charCount}/{GUESTBOOK_LIMITS.maxMessageLength}
              </span>
            )}
            <ListeningOverlay
              isListening={speech.isListening}
              isTranscribing={speech.isTranscribing}
              backend={speech.backend}
              interim={speech.interimTranscript}
              analyser={speech.analyser}
            />
          </div>

          {inlineError && (
            <p
              id="guestbook-inline-error"
              role="alert"
              className="flex items-center gap-1 mt-1 font-hand text-xs text-rose-700 [[data-notes=sticky].dark_&]:text-rose-300"
            >
              <AlertTriangle size={12} aria-hidden="true" />
              {inlineError.message}
            </p>
          )}

          {/* Name input row */}
          <div className="mt-4 flex items-baseline gap-2">
            <label htmlFor="guestbook-name" className="font-hand text-sm opacity-50 shrink-0">
              — signed,
            </label>
            <input
              ref={nameRef}
              id="guestbook-name"
              type="text"
              value={name}
              onChange={handleNameChange}
              placeholder="your name (optional)"
              minLength={GUESTBOOK_LIMITS.minNameLength}
              maxLength={GUESTBOOK_LIMITS.maxNameLength}
              disabled={isDisabled}
              autoComplete="name"
              data-voice-field="guestbook-name"
              aria-invalid={inlineError?.field === 'name' ? 'true' : undefined}
              aria-describedby={inlineError?.field === 'name' ? 'guestbook-inline-error' : undefined}
              className={cn(
                'flex-1 bg-transparent border-0 border-b border-dashed border-[var(--c-ink)]/30',
                'font-hand text-sm md:text-base text-[var(--c-ink)]',
                'placeholder:text-[var(--c-ink)]/35',
                'focus:outline-none focus:border-[var(--c-ink)]/60 focus-visible:border-[var(--c-ink)]/80',
                'disabled:opacity-60',
              )}
            />
          </div>

          {/* Optional collapsible mini-sketch pad */}
          <div className="mt-3">
            <button
              type="button"
              onClick={() => setSketchOpen((prev) => !prev)}
              disabled={isDisabled}
              aria-expanded={sketchOpen}
              aria-controls="guestbook-sketch-pad"
              className={cn(
                'inline-flex items-center gap-1.5 rounded px-1.5 py-1 font-hand text-xs md:text-sm',
                'text-[var(--c-ink)]/65 transition-colors hover:text-[var(--c-ink)]',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--c-ink)]/50',
                'disabled:opacity-50',
              )}
            >
              <span>✎ add a tiny doodle (optional)</span>
              {sketchStrokes.length > 0 ? (
                <span className="font-code text-[10px] opacity-70">
                  ({sketchStrokes.length}/{MAX_SKETCH_STROKES})
                </span>
              ) : null}
              <ChevronDown
                size={13}
                aria-hidden="true"
                className={cn('transition-transform duration-150', sketchOpen && 'rotate-180')}
              />
            </button>

            {sketchOpen ? (
              <div
                id="guestbook-sketch-pad"
                className="mt-2 rounded-lg border border-dashed border-[color-mix(in_srgb,var(--c-ink)_28%,transparent)] bg-[color-mix(in_srgb,var(--c-ink)_5%,transparent)] p-3 select-none"
              >
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2" role="radiogroup" aria-label="Doodle ink color">
                    {GUESTBOOK_SKETCH_PALETTE.map((swatch) => {
                      const selected = sketchColor === swatch.index;
                      return (
                        <button
                          key={swatch.index}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          aria-label={swatch.label}
                          title={swatch.label}
                          disabled={isDisabled}
                          onClick={() => setSketchColor(swatch.index)}
                          className={cn(
                            'size-6 rounded-full border-2 transition-transform focus-ring cursor-pointer',
                            selected
                              ? 'scale-110 border-[var(--c-ink)] ring-2 ring-[color-mix(in_srgb,var(--c-ink)_28%,transparent)] shadow-sm'
                              : 'border-[color-mix(in_srgb,var(--c-ink)_22%,transparent)] opacity-80 hover:opacity-100',
                          )}
                          style={{ backgroundColor: swatch.swatchBg }}
                        />
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="font-code text-[11px] text-[var(--c-ink-muted)]">
                      {sketchStrokes.length} / {MAX_SKETCH_STROKES}
                    </span>
                    <button
                      type="button"
                      onClick={handleSketchUndo}
                      disabled={isDisabled || sketchStrokes.length === 0}
                      aria-label="Undo last stroke"
                      title="Undo last stroke"
                      className="inline-flex size-7 items-center justify-center rounded border border-[color-mix(in_srgb,var(--c-ink)_24%,transparent)] text-[var(--c-ink)] hover:bg-[color-mix(in_srgb,var(--c-ink)_8%,transparent)] disabled:opacity-35 focus-ring cursor-pointer disabled:cursor-not-allowed"
                    >
                      <Undo2 size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={handleSketchClear}
                      disabled={isDisabled || sketchStrokes.length === 0}
                      aria-label="Clear doodle"
                      title="Clear doodle"
                      className="inline-flex size-7 items-center justify-center rounded border border-[color-mix(in_srgb,var(--c-ink)_24%,transparent)] text-[var(--c-ink)] hover:bg-[color-mix(in_srgb,var(--c-ink)_8%,transparent)] disabled:opacity-35 focus-ring cursor-pointer disabled:cursor-not-allowed"
                    >
                      <Trash2 size={13} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="relative">
                  <svg
                    ref={sketchSvgRef}
                    viewBox={`0 0 ${SKETCH_WIDTH} ${SKETCH_HEIGHT}`}
                    onPointerDown={handleSketchPointerDown}
                    onPointerMove={handleSketchPointerMove}
                    onPointerUp={commitActiveSketchStroke}
                    onPointerCancel={commitActiveSketchStroke}
                    onLostPointerCapture={commitActiveSketchStroke}
                    onDragStart={(e) => e.preventDefault()}
                    style={SKETCH_PAD_STYLE}
                    role="img"
                    aria-label="Mini doodle drawing pad"
                    className={cn(
                      'block aspect-[2/1] w-full rounded-md border border-[color-mix(in_srgb,var(--c-ink)_26%,transparent)]',
                      'bg-[color-mix(in_srgb,var(--material-tint,var(--c-paper))_72%,#ffffff)] [[data-notes=sticky].dark_&]:bg-[color-mix(in_srgb,var(--material-tint)_85%,#ffffff)]',
                      'shadow-inner touch-none select-none',
                      sketchStrokes.length >= MAX_SKETCH_STROKES ? 'cursor-not-allowed' : 'cursor-crosshair',
                    )}
                  >
                    {sketchStrokes.map((stroke, idx) => (
                      <polyline
                        key={idx}
                        points={stroke.points.map((p) => `${p.x},${p.y}`).join(' ')}
                        fill="none"
                        stroke={GUESTBOOK_SKETCH_PALETTE[stroke.color].color}
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    ))}
                    {activeStroke ? (
                      <polyline
                        points={activeStroke.points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}
                        fill="none"
                        stroke={GUESTBOOK_SKETCH_PALETTE[activeStroke.color].color}
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    ) : null}
                  </svg>
                  {sketchStrokes.length === 0 && !activeStroke ? (
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 flex items-center justify-center font-hand text-sm text-[var(--c-ink-muted)] opacity-65 select-none"
                    >
                      sketch a tiny doodle here ~
                    </span>
                  ) : null}
                </div>

                {sketchStrokes.length >= MAX_SKETCH_STROKES ? (
                  <p className="mt-1.5 font-code text-[11px] text-[var(--c-ink-muted)]">
                    Stroke limit reached ({MAX_SKETCH_STROKES}/{MAX_SKETCH_STROKES}). Undo or clear to draw more.
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>

          {/* Honeypot — visually hidden, out of tab order, bots will fill it */}
          <input
            type="text"
            name="website"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
            tabIndex={-1}
            aria-hidden="true"
            autoComplete="off"
            className="absolute -left-[9999px] w-0 h-0 opacity-0"
          />

          {/* Submit row */}
          <div className="flex items-center justify-end gap-1 mt-4">
            {(message.length > 0 || speech.isListening || speech.isTranscribing) && (
              <ClearButton
                onClick={() => {
                  if (speech.isListening) speech.stop();
                  speech.reset();
                  baseMessageRef.current = '';
                  setMessage('');
                  setInlineError(null);
                  const ta = textareaRef.current;
                  if (ta) { ta.style.height = 'auto'; ta.focus(); }
                }}
                size={12}
              />
            )}
            {speech.isSupported && (
              <>
                <VoiceBackendToggle
                  isLoading={speech.isLoading}
                  loadProgress={speech.loadProgress}
                  compact
                />
                <MicButton
                  isListening={speech.isListening}
                  isLoading={speech.isLoading}
                  isTranscribing={speech.isTranscribing}
                  isRequestingPermission={speech.isRequestingPermission}
                  loadProgress={speech.loadProgress}
                  onClick={handleMicToggle}
                  disabled={isDisabled}
                  size={16}
                  title={speech.requiresLocalTranscription ? 'Tap to enable Local Transcription for this browser' : undefined}
                />
              </>
            )}
            <button
              type="submit"
              disabled={isDisabled}
              className={cn(
                'flex items-center gap-1.5 px-4 min-h-[44px] rounded-md shadow-sm',
                'bg-[var(--c-ink)] text-[var(--material-tint)]',
                'font-hand font-bold text-sm',
                'sketch-tilt-btn disabled:opacity-40 disabled:cursor-not-allowed',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--c-ink)]/60',
                state === 'submitting' && 'animate-pulse',
              )}
              aria-label={state === 'submitting' ? undefined : 'Pin to wall: post your note'}
            >
              <Pin size={14} aria-hidden="true" />
              {state === 'submitting' ? 'Pinning...' : 'Pin to wall'}
            </button>
          </div>

          {speech.requiresLocalTranscription || speech.error ? (
            <p className="mt-2 text-right font-hand text-xs text-[var(--c-ink)]/65" aria-live="polite">
              {speech.requiresLocalTranscription
                ? 'This browser needs Local Transcription for the mic.'
                : speech.error}
            </p>
          ) : null}

          {/* Error note — coral sticky */}
          {state === 'error' && errorMsg && (
            <div
              role="alert"
              className={cn(
                'relative mt-4 p-3 shadow-sm animate-inline-error',
                'bg-paper-coral dark:bg-paper-coral-dark',
                'text-orange-900 dark:text-orange-200',
                'font-hand text-sm',
              )}
            >
              <TapeStrip size="sm" />
              <span className="block pt-1">{errorMsg}</span>
            </div>
          )}
        </form>

      {/* Success toast — fixed top-right */}
      <Presence exitDurationMs={220}>
        {showToast && <GuestbookSuccessToast key="guestbook-toast" />}
      </Presence>
    </div>
  );
}
