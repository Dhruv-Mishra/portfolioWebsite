"use client";

import './voice-stage.css';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type RefObject } from 'react';
import { MicOff, NotebookPen, Phone, RotateCcw } from 'lucide-react';
import { useEffectiveReducedMotion } from '@/hooks/useEffectiveReducedMotion';
import { VOICE_VEIL_TOKENS as VEIL, Z_INDEX } from '@/lib/designTokens';
import {
  enableVoiceCapture,
  getServerVoiceSessionSnapshot,
  getVoiceSessionSnapshot,
  requestVoiceHangup,
  retryVoiceSession,
  subscribeVoiceSession,
  VOICE_EXIT_VEIL_MS,
  VOICE_SUBTITLE_FADE_MS,
  type VoiceToolTraceEntry,
} from '@/lib/voiceSessionRuntime';
import { createDoodleRig } from '@/components/voice/doodleRig';
import VoiceDoodle from '@/components/voice/VoiceDoodle';

const SCRATCHPAD_CHIP_HIDE_MS = 2_500;

function formatTracePrefix(status: VoiceToolTraceEntry['status']): string {
  if (status === 'running') return '✎';
  if (status === 'ok') return '✓';
  if (status === 'cancelled') return '×';
  return '!';
}

function formatTraceChipText(entry: VoiceToolTraceEntry): string {
  const prefix = formatTracePrefix(entry.status);
  if (entry.status === 'running') return `${prefix} ${entry.label}…`;
  const ms = typeof entry.durationMs === 'number' ? ` · ${entry.durationMs}ms` : '';
  return `${prefix} ${entry.label}${ms}`;
}

const STAGE_STYLE = {
  zIndex: Z_INDEX.voice,
  '--voice-veil-in': `${VEIL.introMs}ms`,
  '--voice-veil-out': `${VEIL.dockMs}ms`,
  '--voice-morph': `${VEIL.morphMs}ms`,
  '--voice-chrome-out': `${VEIL.introExitMs}ms`,
  '--voice-dock-out': `${VEIL.dockExitMs}ms`,
  '--voice-caption-fade': `${VOICE_SUBTITLE_FADE_MS}ms`,
  '--voice-farewell': `${VOICE_EXIT_VEIL_MS - VEIL.teardownMarginMs}ms`,
} as CSSProperties;

const FOCUS = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--c-focus)]';
const PILL = `pointer-events-auto inline-flex min-h-11 items-center gap-2 rounded-sm bg-[var(--c-polaroid)] px-4 font-hand text-base text-[var(--c-polaroid-ink)] shadow-sticker -rotate-1 ${FOCUS}`;
const HANGUP = `voice-hangup press inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-rose-600 text-white shadow-sticker ${FOCUS}`;
const SCRATCHPAD_TOGGLE = `inline-flex h-10 w-10 shrink-0 items-center justify-center press rounded-full bg-[var(--c-polaroid)] text-[var(--c-polaroid-ink)] shadow-sticker ${FOCUS}`;

export default function VoiceStage() {
  const snapshot = useSyncExternalStore(
    subscribeVoiceSession,
    getVoiceSessionSnapshot,
    getServerVoiceSessionSnapshot,
  );
  const reducedMotion = useEffectiveReducedMotion();
  const stageRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLDivElement>(null);
  const dockPortraitRef = useRef<HTMLDivElement>(null);
  const modalHangupRef = useRef<HTMLButtonElement>(null);
  const dockHangupRef = useRef<HTMLButtonElement>(null);
  const wasModalRef = useRef(false);
  const [rig] = useState(createDoodleRig);
  const [scratchpadGen, setScratchpadGen] = useState<number | null>(null);
  const [dismissedTraceKey, setDismissedTraceKey] = useState<string | null>(null);

  const exiting = snapshot.hud === 'exiting';
  const intro = !exiting && (snapshot.hud === 'intro' || !snapshot.introComplete);
  // The intro is a full-screen veil; an exit that starts there fades out in place.
  const modal = intro || (exiting && !snapshot.introComplete);
  const spoken = snapshot.lowNetwork ? '' : (snapshot.agentLine || snapshot.userLine).trim();
  const retryable = !exiting && snapshot.recovery === 'retryable';
  const caption = exiting ? (snapshot.exitLine || snapshot.status) : (spoken || snapshot.status);
  const showEnableMic = Boolean(
    !exiting && !snapshot.micLive && !retryable && snapshot.error
    && /microphone|voice input/i.test(snapshot.error),
  );
  const toolTrace = snapshot.toolTrace ?? [];
  const scratchpadOpen = scratchpadGen === snapshot.generation && !exiting && toolTrace.length > 0;
  const latestTrace = toolTrace.length > 0 ? toolTrace[toolTrace.length - 1] : null;
  const latestTraceKey = latestTrace ? `${latestTrace.id}:${latestTrace.status}` : null;
  const showTraceChip = Boolean(
    !modal && !exiting && latestTrace && !scratchpadOpen
    && (latestTrace.status === 'running' || dismissedTraceKey !== latestTraceKey),
  );

  useEffect(() => {
    if (!latestTrace || latestTrace.status === 'running') return;
    const key = `${latestTrace.id}:${latestTrace.status}`;
    const timer = setTimeout(() => {
      setDismissedTraceKey(key);
    }, SCRATCHPAD_CHIP_HIDE_MS);
    return () => clearTimeout(timer);
  }, [latestTrace]);

  // When the intro hands over to the dock, the portrait flies down from where it was drawn large.
  useLayoutEffect(() => {
    const wasModal = wasModalRef.current;
    wasModalRef.current = modal;
    const hero = heroRef.current;
    const dock = dockPortraitRef.current;
    if (modal || !wasModal || reducedMotion || !hero || !dock) return;
    const from = hero.getBoundingClientRect();
    const to = dock.getBoundingClientRect();
    const dx = from.x + from.width / 2 - to.x - to.width / 2;
    const dy = from.y + from.height / 2 - to.y - to.height / 2;
    const animation = dock.animate(
      [{ transform: `translate(${dx}px, ${dy}px) scale(${from.width / to.width})` }, { transform: 'none' }],
      { duration: VEIL.morphMs, easing: VEIL.morphEasing },
    );
    return () => animation.cancel();
  }, [modal, reducedMotion]);

  useEffect(() => {
    if (!modal) return;
    const stage = stageRef.current;
    if (!stage) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const background: Array<[HTMLElement, boolean]> = [];
    // Isolate sibling branches, never an ancestor containing the overlay itself.
    for (let branch: HTMLElement | null = stage; branch?.parentElement && branch !== document.body; branch = branch.parentElement) {
      for (const sibling of branch.parentElement.children) {
        if (sibling === branch || !(sibling instanceof HTMLElement)) continue;
        background.push([sibling, sibling.inert]);
        sibling.inert = true;
      }
    }
    modalHangupRef.current?.focus();
    return () => {
      for (const [element, inert] of background) element.inert = inert;
      if (previous?.isConnected !== false) previous?.focus();
    };
  }, [modal]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      // A live call leaves the page usable, so Escape belongs to the page unless focus is in the dock.
      if (!modal && !stageRef.current?.contains(document.activeElement)) return;
      event.preventDefault();
      requestVoiceHangup();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modal]);

  const hangup = (ref: RefObject<HTMLButtonElement | null>) => (
    <button
      ref={ref}
      type="button"
      onClick={() => requestVoiceHangup()}
      className={HANGUP}
      aria-label="Hang up voice call"
      title="Hang up"
    >
      <Phone size={17} aria-hidden className="rotate-[135deg]" />
    </button>
  );
  const retry = retryable ? (
    <button type="button" onClick={() => { void retryVoiceSession(); }} className={PILL}>
      <RotateCcw size={14} aria-hidden />
      Try again
    </button>
  ) : null;
  const enableMic = showEnableMic ? (
    <button type="button" onClick={() => enableVoiceCapture()} className={PILL}>
      <MicOff size={14} aria-hidden />
      Enable mic
    </button>
  ) : null;

  return (
    <div
      ref={stageRef}
      role={modal ? 'dialog' : 'complementary'}
      aria-modal={modal || undefined}
      aria-label="Voice agent"
      aria-labelledby={modal ? 'voice-stage-title' : undefined}
      data-voice-stage
      data-veil={exiting ? 'exiting' : intro ? 'intro' : 'live'}
      className="pointer-events-none fixed inset-0 h-[100dvh]"
      style={STAGE_STYLE}
    >
      <div aria-hidden className="voice-stage-veil absolute inset-0" />

      {modal ? null : (
        <div aria-hidden className="voice-edge-halo absolute inset-0" data-phase={snapshot.phase}>
          <span><span className="calm" /><span className="act" /></span>
          <span><span className="calm" /><span className="act" /></span>
        </div>
      )}

      {/* Stays mounted after the intro so its text fades out instead of vanishing. */}
      <div className="voice-stage-chrome absolute inset-0 flex h-[100dvh] flex-col" inert={!modal}>
        <header className="relative flex items-center justify-between gap-4 px-5 pt-[max(1rem,env(safe-area-inset-top))] md:px-8">
          <p id="voice-stage-title" className="font-hand text-lg text-[var(--c-ink-muted)]">On a call with AI Dhruv</p>
          <div className="pointer-events-auto flex items-center gap-2">{modal ? retry : null}{hangup(modalHangupRef)}</div>
        </header>
        <div className="relative flex flex-1 flex-col items-center justify-center px-6">
          <div ref={heroRef} className="voice-hero size-44 md:size-56">
            {modal ? <VoiceDoodle phase={snapshot.phase} rig={rig} reducedMotion={reducedMotion} /> : null}
          </div>
          {/* A fixed height, so he stays put while the words under him change. */}
          <div className="mt-10 flex min-h-0 shrink basis-44 flex-col items-center">
            <p role="status" aria-live="polite" className="voice-stage-caption max-w-xl text-center font-body text-2xl leading-snug text-[var(--c-heading)] md:text-3xl">
              {caption}
            </p>
            {exiting ? null : snapshot.error ? (
              modal ? <p role="alert" className="mt-3 max-w-xl text-center font-body text-base text-rose-700 dark:text-rose-200">{snapshot.error}</p> : null
            ) : (
              <p className="mt-3 text-center font-hand text-lg text-[var(--c-ink-muted)]">{snapshot.welcomeHint}</p>
            )}
            {modal && enableMic ? <div className="mt-5">{enableMic}</div> : null}
          </div>
        </div>
      </div>

      {modal ? null : (
        <>
          {showTraceChip && latestTrace ? (
            <div
              role="status"
              aria-live="polite"
              className="voice-scratchpad-chip pointer-events-none absolute font-code text-xs text-[var(--c-ink)]"
              data-status={latestTrace.status}
            >
              <span className="truncate">{formatTraceChipText(latestTrace)}</span>
            </div>
          ) : null}

          <div className="voice-live-dock pointer-events-auto absolute flex items-center gap-3">
            <div ref={dockPortraitRef} className="voice-dock-portrait"><VoiceDoodle phase={snapshot.phase} rig={rig} reducedMotion={reducedMotion} size="dock" /></div>
            <div className="voice-dock-controls flex items-center gap-2.5">
              {toolTrace.length > 0 && !exiting ? (
                <button
                  type="button"
                  onClick={() => setScratchpadGen((prev) => (prev === snapshot.generation ? null : snapshot.generation))}
                  className={SCRATCHPAD_TOGGLE}
                  aria-expanded={scratchpadOpen}
                  aria-label="Toggle agent scratchpad"
                  title="Agent scratchpad"
                >
                  <NotebookPen size={16} aria-hidden="true" />
                </button>
              ) : null}
              {retry}
              {hangup(dockHangupRef)}
            </div>
          </div>
          <div
            data-scratchpad-open={scratchpadOpen ? 'true' : undefined}
            className="voice-live-captions pointer-events-none absolute flex w-[min(24rem,calc(100vw-1.5rem))] flex-col items-end gap-3"
          >
            {snapshot.error && !exiting ? (
              <p role="alert" className="max-w-[18rem] text-right font-body text-sm leading-snug text-rose-700 dark:text-rose-200">{snapshot.error}</p>
            ) : null}
            {spoken || exiting ? (
              <div
                role="status"
                aria-live="polite"
                data-subtitle-phase={exiting ? 'visible' : snapshot.subtitlePhase}
                className="voice-dock-transcript font-body text-base leading-snug text-[var(--c-ink)]"
              >
                <div className="flex max-h-[6.5rem] flex-col justify-end overflow-hidden"><p className="whitespace-pre-wrap">{exiting ? caption : spoken}</p></div>
                <svg className="voice-bubble-tail" viewBox="0 0 24 16" aria-hidden="true"><path d="M2 0q2 9 16 14Q12 8 15 0" /></svg>
              </div>
            ) : null}
            {enableMic}
            {scratchpadOpen && toolTrace.length > 0 && !exiting ? (
              <aside
                aria-label="Agent scratchpad"
                className="voice-scratchpad-popover pointer-events-auto"
              >
                <div className="voice-scratchpad-head font-hand text-sm text-[var(--c-heading)]">
                  <span>Agent scratchpad</span>
                  <span className="font-code text-[11px] text-[var(--c-ink-muted)]">
                    {Math.min(toolTrace.length, 5)} {toolTrace.length === 1 ? 'step' : 'steps'}
                  </span>
                </div>
                <ol className="voice-scratchpad-list font-code text-xs">
                  {toolTrace.slice(-5).map((entry) => (
                    <li key={`${entry.id}-${entry.startedAt}`} className="voice-scratchpad-item" data-status={entry.status}>
                      <span className="voice-scratchpad-mark" aria-hidden="true">{formatTracePrefix(entry.status)}</span>
                      <span className="min-w-0 flex-1 truncate">{entry.label}</span>
                      {typeof entry.durationMs === 'number' ? (
                        <span className="shrink-0 text-[var(--c-ink-muted)]">{entry.durationMs}ms</span>
                      ) : entry.status === 'running' ? (
                        <span className="shrink-0 text-[var(--c-ink-muted)]">…</span>
                      ) : null}
                    </li>
                  ))}
                </ol>
              </aside>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}
