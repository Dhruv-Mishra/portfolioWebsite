"use client";

import { useEffect, useId, useRef } from 'react';
import { VOICE_DOODLE_TOKENS as T } from '@/lib/designTokens';
import { cn } from '@/lib/utils';
import type { VoiceAgentPhase } from '@/lib/voiceAgentProtocol';
import { getVoicePlaybackLevel, subscribeVoicePlaybackLevel } from '@/lib/voiceAudio';

interface VoiceDoodleProps {
  phase: VoiceAgentPhase;
  reducedMotion: boolean;
  size?: 'hero' | 'dock';
}

const PART = { viewBox: '0 0 100 100', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

/**
 * AI Dhruv on the phone, drawn as a sticker. His mouth follows the agent's voice; voice-stage.css gives every call
 * phase a pose. The parts that move are separate elements, so only transform and opacity change and the drawing is
 * never repainted.
 */
export default function VoiceDoodle({ phase, reducedMotion, size = 'hero' }: VoiceDoodleProps) {
  const clip = useId();
  const nodRef = useRef<HTMLDivElement>(null);
  const smileRef = useRef<SVGSVGElement>(null);
  const mouthRef = useRef<SVGSVGElement>(null);

  // The loop runs only while the agent is audible.
  useEffect(() => {
    const nod = nodRef.current;
    const smile = smileRef.current;
    const mouth = mouthRef.current;
    if (!nod || !smile || !mouth || reducedMotion) return;
    let target = 0;
    let smoothed = 0;
    let written = 0;
    let frame = 0;
    let last = 0;
    const write = (value: number) => {
      const open = T.mouthRest + Math.min(1, value * T.mouthGain) * (1 - T.mouthRest);
      mouth.style.transform = value ? `scaleY(${open})` : '';
      mouth.style.opacity = value ? '1' : '';
      smile.style.opacity = value ? '0' : '';
      nod.style.transform = value ? `translateY(${value * T.nod * 100}%)` : '';
      written = value;
    };
    const tick = (now: number) => {
      const dt = Math.min(Math.max(now - last, 0), T.maxStepMs);
      last = now;
      const tau = target > smoothed ? T.attackMs : T.releaseMs;
      smoothed += (target - smoothed) * (1 - Math.exp(-dt / tau));
      if (target === 0 && smoothed < T.epsilon) {
        frame = 0;
        smoothed = 0;
        write(0);
        return;
      }
      if (Math.abs(smoothed - written) > T.epsilon) write(smoothed);
      frame = requestAnimationFrame(tick);
    };
    const onLevel = (value: number) => {
      target = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
      if (frame || target === 0) return;
      last = performance.now();
      frame = requestAnimationFrame(tick);
    };
    onLevel(getVoicePlaybackLevel());
    const unsubscribe = subscribeVoicePlaybackLevel(onLevel);
    return () => {
      unsubscribe();
      cancelAnimationFrame(frame);
      write(0);
    };
  }, [reducedMotion]);

  return (
    <div data-phase={phase} data-size={size} className={cn('voice-doodle', size === 'hero' ? 'size-44 md:size-56' : 'size-16 md:size-18')} aria-hidden>
      {/* Sound going out while he talks and coming in while he listens. */}
      <svg {...PART} className="doodle-wave"><path d="M-4 38q-6 12 0 24M104 38q6 12 0 24" /></svg>
      <svg {...PART} className="doodle-wave"><path d="M-11 32q-10 18 0 36M111 32q10 18 0 36" /></svg>
      <div ref={nodRef} className="doodle-nod">
        <div className="doodle-sketch">
          <svg {...PART}>
            <clipPath id={clip}><circle cx="50" cy="50" r="46" /></clipPath>
            <circle cx="50" cy="50" r="46" className="doodle-paper" />
            <g clipPath={`url(#${clip})`}>
              <path className="doodle-shirt" d="M12 106C14 88 28 82 40 78h18c12 4 27 10 30 28Z" />
              <path className="doodle-skin" d="M41 66v13q8 8 16 0V66Z" />
              <path className="doodle-collar" d="m40 77 9 12 9-12 6 4-11 15h-8L34 81Z" />
            </g>
            <path className="doodle-skin" d="M29 45c-7-3-7 11 0 12M69 45c7-3 7 11 0 12" />
            <path className="doodle-skin" d="M29 42c-1 20 7 33 20 33s21-13 20-33c0-14-9-20-20-20s-20 6-20 20Z" />
            <path className="doodle-beard" d="M29 49c1 17 9 26 20 26s19-9 20-26c-3 9-6 12-11 10-5-3-13-3-18 0-5 2-8-1-11-10Z" />
            <path className="doodle-hair" d="M27 45c-5-12 0-24 10-26 2-8 15-11 21-6 9-3 18 6 15 16 3 6 0 13-2 17-1-8-4-12-9-15-8 4-19 3-25-1-5 3-8 7-10 15Z" />
            <path className="doodle-line" d="M49 48q-3 6 1 7M38 20q7-2 12 2M58 13q2 4-1 8" />
          </svg>
          <svg {...PART} className="doodle-brows"><path d="M35 39.500q6-4 11-.5M53 39q5-3.500 11 .5" /></svg>
          <svg {...PART} className="doodle-eyes"><ellipse cx="41" cy="46.500" rx="2.500" ry="3.200" /><ellipse cx="58" cy="46.500" rx="2.500" ry="3.200" /></svg>
          <svg {...PART} className="doodle-eyes-shut"><path d="M37 47.500q4-4 8 0M54 47.500q4-4 8 0" /></svg>
          <svg {...PART} className="doodle-eyes-crossed"><path d="m38 43 6 7m0-7-6 7M55 43l6 7m0-7-6 7" /></svg>
          <svg {...PART} ref={smileRef} className="doodle-smile"><path d="M43 65q6 4.500 13 0" /></svg>
          <svg {...PART} ref={mouthRef} className="doodle-mouth"><path d="M42.500 63.500q6.500-1.500 13 0 0 8.500-6.500 8.500t-6.500-8.500Z" /></svg>
          <svg {...PART} className="doodle-phone"><path className="doodle-cord" d="M80 72q6 2 2 6t2 6-2 6 3 7" /><path d="M70 31q0-4 4-4h6c12 2 16 11 16 22s-4 20-16 22h-6q-4 0-4-4v-5q0-4 4-4h4c6-1 8-4 8-9s-2-8-8-9h-4q-4 0-4-4Z" /><path className="doodle-line" d="M74 32v3M74 63v3" /></svg>
          <span className="doodle-thought"><span /><span /><span /></span>
          <svg {...PART} className="doodle-pencil"><path d="M4 96h16" /><path className="doodle-lead" d="m12 94 2-9 14-14 7 7-14 14Z" /></svg>
        </div>
      </div>
    </div>
  );
}
