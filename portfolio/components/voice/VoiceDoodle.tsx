"use client";

import { useId, useLayoutEffect, useRef } from 'react';
import { createDoodlePainter } from '@/components/voice/doodleDrawing';
import type { DoodleRig } from '@/components/voice/doodleRig';
import { useDoodleActing } from '@/components/voice/useDoodleActing';
import { readVoiceMouth } from '@/lib/voiceAudio';
import { cn } from '@/lib/utils';
import type { VoiceAgentPhase } from '@/lib/voiceAgentProtocol';
import './voice-doodle.css';

interface VoiceDoodleProps {
  phase: VoiceAgentPhase;
  /** Shared between portraits, so the one in the dock carries on from the large one. */
  rig: DoodleRig;
  reducedMotion: boolean;
  size?: 'hero' | 'dock';
}

const PART = { viewBox: '0 0 100 100', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

/**
 * AI Dhruv on the phone. useDoodleActing.ts decides what he does, doodleRig.ts works out where that puts every part of him,
 * and doodleDrawing.ts paints them on the canvas. What is left here only breathes, in voice-doodle.css.
 */
export default function VoiceDoodle({ phase, rig, reducedMotion, size = 'hero' }: VoiceDoodleProps) {
  const clip = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  useDoodleActing(rootRef, rig, phase, reducedMotion);
  useLayoutEffect(
    () => rig.attach(createDoodlePainter(rootRef.current!), { readMouth: readVoiceMouth, still: reducedMotion, small: size === 'dock' }),
    [rig, reducedMotion, size],
  );

  return (
    <div ref={rootRef} data-phase={phase} data-size={size} className={cn('voice-doodle', size === 'hero' ? 'size-44 md:size-56' : 'size-16 md:size-18')} aria-hidden>
      <div className="doodle-hearing"><svg {...PART}><path d="M-4 38q-6 12 0 24M104 38q6 12 0 24" /></svg></div>
      <svg {...PART}><circle className="d-paper" cx="50" cy="50" r="46" /></svg>
      <svg {...PART} className="doodle-chest"><clipPath id={clip}><circle cx="50" cy="50" r="46" /></clipPath><g clipPath={`url(#${clip})`}><path className="d-shirt" d="M-2 108C0 93 8 87 20 83.5 26 81.5 30 79.5 33 76h32c3 3.5 7 5.5 13 7.5 12 3.5 20 9.5 22 24.5Z" /><path className="d-fold" d="M16 93q3 5 3 12M82 93q-3 5-3 12" /><path className="d-skin" d="M36 58v14c0 3-2.2 5-5 6.5 3.5 6.5 10 10 18 10s14.5-3.5 18-10c-2.8-1.5-5-3.5-5-6.5V58Z" /><path className="d-shade" d="M36 64c3 8 8.5 12.5 13 12.5S59 72 62 64v8.5c-2.5 6-7 9-13 9s-10.5-3-13-9Z" /><path className="d-soft" d="M42.5 86.5q2.5-.8 4 1M55.5 86.5q-2.5-.8-4 1" /><path className="d-collar" d="M31.5 76.2C33.5 83 40 88 49 88s15.5-5 17.5-11.8l3 1.6C67.5 86.5 59.5 91.5 49 91.5S30.5 86.5 28.5 77.8Z" /></g></svg>
      <canvas className="doodle-ink" />
      {/* The near side of the frame, in front of his arms. */}
      <svg {...PART}><path className="d-rim" d="M6.9 66A46 46 0 0 0 93.1 66" /></svg>
      <svg {...PART} className="doodle-note"><path d="M8 22V10l9-2v11" /><ellipse cx="5.5" cy="22.5" rx="3" ry="2.3" /><ellipse cx="14.5" cy="19.5" rx="3" ry="2.3" /></svg>
      <span className="doodle-thought"><span /><span /><span /></span>
    </div>
  );
}
