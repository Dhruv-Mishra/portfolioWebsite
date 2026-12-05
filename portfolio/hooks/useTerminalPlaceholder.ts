"use client";

/**
 * Cycling placeholders type and erase hints into a `<span>` while the input is empty.
 * Marks the span's parent with `data-typing` so the block cursor stays solid while characters stream and
 * blinks during pauses. It holds still while the terminal is off screen, and under reduced motion it shows one
 * static hint.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { TIMING_TOKENS } from '@/lib/designTokens';
import { useEffectiveReducedMotion } from '@/hooks/useEffectiveReducedMotion';

const PHRASES = [
  'try "help"…',
  'try "projects"…',
  'try "neofetch"…',
  'try "joke"…',
  '"about" me?',
  'type a command…',
] as const;

interface CyclingPlaceholderOptions {
  inactiveText?: string;
  typeStartDelay?: number;
  pauseDuration?: number;
}

export function useCyclingPlaceholder(
  phrases: readonly string[],
  isActive: boolean,
  {
    inactiveText = phrases[0] ?? '',
    typeStartDelay = 0,
    pauseDuration = TIMING_TOKENS.pauseExtra,
  }: CyclingPlaceholderOptions = {},
) {
  const elRef = useRef<HTMLSpanElement | null>(null);
  const initializedRef = useRef(false);
  const [mountVersion, setMountVersion] = useState(0);
  const idxRef = useRef(0);
  const reducedMotion = useEffectiveReducedMotion();

  const ref = useCallback((node: HTMLSpanElement | null) => {
    if (elRef.current === node) return;
    elRef.current = node;
    if (initializedRef.current) {
      setMountVersion((version) => version + 1);
    }
  }, []);

  useEffect(() => {
    initializedRef.current = true;
    const el = elRef.current;
    if (!el) return;
    if (!isActive || reducedMotion || phrases.length === 0) {
      el.textContent = isActive ? phrases[0] ?? '' : inactiveText;
      return;
    }

    let timer: ReturnType<typeof setTimeout> | undefined;
    // Off screen the typing waits where it is: each character is a layout and a paint nobody sees.
    let visible = true;
    let parked: (() => void) | null = null;
    const schedule = (next: () => void, ms: number) => {
      timer = setTimeout(() => {
        if (visible) next();
        else parked = next;
      }, ms);
    };
    const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? true;
      if (!visible || !parked) return;
      const next = parked;
      parked = null;
      next();
    });
    observer?.observe(el);
    const setTyping = (typing: boolean) => {
      if (el.parentElement) el.parentElement.dataset.typing = String(typing);
    };

    // One recursive timer walks type → pause → erase → pause for each phrase.
    const step = (text: string, length: number, erasing: boolean) => {
      el.textContent = text.slice(0, length);
      if (!erasing && length < text.length) {
        schedule(() => step(text, length + 1, false), TIMING_TOKENS.placeholderTypeSpeed);
      } else if (!erasing) {
        setTyping(false);
        schedule(() => {
          setTyping(true);
          step(text, length - 1, true);
        }, pauseDuration);
      } else if (length > 0) {
        schedule(() => step(text, length - 1, true), TIMING_TOKENS.placeholderEraseSpeed);
      } else {
        setTyping(false);
        idxRef.current += 1;
        schedule(cycle, TIMING_TOKENS.pauseShort + typeStartDelay);
      }
    };
    const cycle = () => {
      setTyping(true);
      step(phrases[idxRef.current % phrases.length], 1, false);
    };

    schedule(cycle, TIMING_TOKENS.initialDelay + typeStartDelay);
    return () => {
      clearTimeout(timer);
      observer?.disconnect();
      setTyping(false);
    };
  }, [mountVersion, phrases, isActive, reducedMotion, inactiveText, typeStartDelay, pauseDuration]);

  return ref;
}

export function useTerminalPlaceholder(isActive: boolean) {
  return useCyclingPlaceholder(PHRASES, isActive);
}
