"use client";

import { useId, useLayoutEffect, useRef } from 'react';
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
/** His forearm from the wrist down, with the sleeve pushed up. */
const FOREARM = <><path className="d-skin" d="M-3.6-1.5C-3.9 7-5.2 13-5.7 22H5.7C5.2 13 3.9 7 3.6-1.5" /><path className="d-shade" d="M3.6-1.5C3.9 7 5.2 13 5.7 22H2.2C2.6 13 1.7 7 1.3-1.5Z" /><path className="d-shirt" d="M-6.7 15.5q6.7 2.6 13.4 0L9.5 62h-19Z" /><path className="d-fold" d="M-6.9 19q6.9 2.6 13.8 0" /></>;

/**
 * AI Dhruv on the phone, drawn from a photo. The rig (doodleRig.ts) moves every element with a `data-part`,
 * useDoodleActing.ts decides what he does, and voice-doodle.css colours him and keeps him breathing.
 */
export default function VoiceDoodle({ phase, rig, reducedMotion, size = 'hero' }: VoiceDoodleProps) {
  const id = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  useDoodleActing(rootRef, rig, phase, reducedMotion);
  useLayoutEffect(() => rig.attach(rootRef.current!, readVoiceMouth, reducedMotion), [rig, reducedMotion]);

  return (
    <div ref={rootRef} data-phase={phase} data-size={size} className={cn('voice-doodle', size === 'hero' ? 'size-44 md:size-56' : 'size-16 md:size-18')} aria-hidden>
      {/* Sound: out with his voice or the ringing, and in while he listens. */}
      <div data-part="waveNear" className="doodle-layer doodle-wave"><svg {...PART}><path d="M-4 38q-6 12 0 24M104 38q6 12 0 24" /></svg></div>
      <div data-part="waveFar" className="doodle-layer doodle-wave"><svg {...PART}><path d="M-11 32q-10 18 0 36M111 32q10 18 0 36" /></svg></div>
      <div className="doodle-wave doodle-hearing"><svg {...PART}><path d="M-4 38q-6 12 0 24M104 38q6 12 0 24" /></svg></div>
      <svg {...PART}>
        <clipPath id={`${id}disc`}><circle cx="50" cy="50" r="46" /></clipPath>
        {/* Hands may reach out over the top of the frame but never through the bottom. */}
        <clipPath id={`${id}open`}><path d="M-60-60H160V66H93.1A46 46 0 0 1 6.9 66H-60Z" /></clipPath>
        <circle className="d-paper" cx="50" cy="50" r="46" />
      </svg>
      <div data-part="torso" className="doodle-layer">
        <svg {...PART} className="doodle-chest"><g clipPath={`url(#${id}disc)`}><path className="d-shirt" d="M-2 108C0 93 8 87 20 83.5 26 81.5 30 79.5 33 76h32c3 3.5 7 5.5 13 7.5 12 3.5 20 9.5 22 24.5Z" /><path className="d-fold" d="M16 93q3 5 3 12M82 93q-3 5-3 12" /><path className="d-skin" d="M36 58v14c0 3-2.2 5-5 6.5 3.5 6.5 10 10 18 10s14.5-3.5 18-10c-2.8-1.5-5-3.5-5-6.5V58Z" /><path className="d-shade" d="M36 64c3 8 8.5 12.5 13 12.5S59 72 62 64v8.5c-2.5 6-7 9-13 9s-10.5-3-13-9Z" /><path className="d-soft" d="M42.5 86.5q2.5-.8 4 1M55.5 86.5q-2.5-.8-4 1" /><path className="d-collar" d="M31.5 76.2C33.5 83 40 88 49 88s15.5-5 17.5-11.8l3 1.6C67.5 86.5 59.5 91.5 49 91.5S30.5 86.5 28.5 77.8Z" /></g></svg>
      </div>
      <div className="doodle-upper">
        <div data-part="head" className="doodle-layer doodle-head">
          <svg {...PART}><path className="d-skin" d="M32.5 45c-4.3-2.3-5.7 1-5 5.3.7 4 2.5 7 5.8 6M65.5 45c4.3-2.3 5.7 1 5 5.3-.7 4-2.5 7-5.8 6" /><path className="d-soft" d="M29.8 48.5q.9 1.8.9 4.3M68.2 48.5q-.9 1.8-.9 4.3" /><path className="d-skin" d="M32 36c-.5 8-.4 14.5.3 19.3.4 3.4 1.3 6.4 2.9 8.9 1.9 3 4.5 6 7.3 8.2 1.7 1.4 3.9 2.1 6.5 2.1s4.8-.7 6.5-2.1c2.8-2.2 5.4-5.2 7.3-8.2 1.6-2.5 2.5-5.5 2.9-8.9.7-4.8.8-11.3.3-19.3-2-10-32-10-34 0Z" /><path className="d-shade" d="M66 36c.5 8 .4 14.5-.3 19.3-.4 3.4-1.3 6.4-2.9 8.9-1.9 3-4.5 6-7.3 8.2-1.7 1.4-3.9 2.1-6.5 2.1 4.3-1.5 7.5-4.5 9.2-8.5 1.5-3.7 4-6.5 4.6-11 .5-5 .4-12-1.3-17Z" /><path className="d-hollow" d="M32.8 57c3 1.3 5.4 3.7 6.3 6.8.7 2.7 2 5.7 3.8 8.7-3-2.3-5.7-5.3-7.7-8.3-1.3-2-2-4.4-2.4-7.2Z" /><path className="d-stubble" d="M37 66.5c3 2 7.5 3.3 12 3.3s9-1.3 12-3.3c-1.7 2.2-3.6 4.3-5.5 5.9-1.7 1.4-3.9 2.1-6.5 2.1s-4.8-.7-6.5-2.1c-1.9-1.6-3.8-3.7-5.5-5.9Z" /><path className="d-fade" d="M29.6 30c-.5 6 .2 11.5 2.2 17l1.7-.3c-.3-4 .2-7 1.7-10ZM68.4 30c.5 6-.2 11.5-2.2 17l-1.7-.3c.3-4-.2-7-1.7-10Z" /></svg>
          <div data-part="features" className="doodle-layer">
            <svg {...PART}>
              <clipPath id={`${id}lidL`}><path data-part="lidClipL" /></clipPath>
              <clipPath id={`${id}lidR`}><path data-part="lidClipR" /></clipPath>
              <path data-part="whiteL" className="d-white" /><path data-part="whiteR" className="d-white" />
              <g clipPath={`url(#${id}lidL)`}><g data-part="irisL"><circle className="d-iris" cx="40.5" cy="47.9" r="2.4" /><circle className="d-glint" cx="41.3" cy="47" r=".75" /></g></g>
              <g clipPath={`url(#${id}lidR)`}><g data-part="irisR"><circle className="d-iris" cx="57.5" cy="47.9" r="2.4" /><circle className="d-glint" cx="58.3" cy="47" r=".75" /></g></g>
              <path data-part="lashL" className="d-lid" /><path data-part="lashR" className="d-lid" />
              <g data-part="browL"><path className="d-brow" d="M34.8 42.3c3-2.5 7-2.3 11 .2l-.4 2.1c-3.6-1.7-7-2.1-10.3-1.3Z" /></g>
              <g data-part="browR"><path className="d-brow" d="M63.2 42.3c-3-2.5-7-2.3-11 .2l.4 2.1c3.6-1.7 7-2.1 10.3-1.3Z" /></g>
              <g data-part="nose"><path className="d-soft" d="M51.3 47.5c.4 3.5 1.5 6 1.6 8.5" /><path className="d-nostril" d="M45.3 56.8q-1 1.8.9 2.1 2.8 1.5 5.6 0 1.9-.3.9-2.1" /></g>
              <path data-part="dimples" className="d-soft" />
              <path data-part="lip" className="d-lips" />
              <path data-part="mouth" className="d-cavity" />
              <path data-part="tongue" className="d-tongue" />
              <path data-part="teeth" className="d-teeth" />
              <path data-part="mouthLine" className="d-line" />
              <path data-part="tip" className="d-tip" />
            </svg>
          </div>
          <div data-part="hair" className="doodle-layer doodle-hair"><svg {...PART}><path className="d-hair" d="M31 41c-1.9-3-2.9-6.3-2.8-9.5-1.5-2.5-1.3-5.9.4-8.1-.3-3.2 1.7-5.9 4.7-6.7.9-2.8 4.1-4.5 7.1-3.9 2.3-1.9 6.2-2.2 8.9-.9 2.9-1.2 7-.3 9.1 2 3.3.2 6.2 2.7 6.8 5.9 2.7 1.5 4.2 4.9 3.5 8 1.2 4.5.4 8.9-1.7 13.2-.4-1.9-1-3.5-2.2-4.8-1.7.4-3.3.1-4.6-.9-2.2 1.5-5 1.9-7.3 1-1.5 2-4.3 3-7.2 2.4l.4-1.3c-2.3.5-4.6-.1-6.4-1.5-1.5 1.4-3.9 1.4-5.7 1.8-1.3.9-2.3 1.9-3 3.3Z" /><path className="d-sheen" d="M31.5 26q1-4 4.5-6.5M35.8 29q1.3-5.5 6-8.5M41.5 29q2-5 7-7.5M48 28.5q3-4.8 8-5M55 29q3.2-3 7-2M40 16.8q3.5-1.8 7-.8M51.5 16q4.2-.3 7 2.2M61.5 21q2.6 1.2 3.6 4.2M38.5 33.5q2-1.7 4.5-1.7M58 32.8q2-1 4-.6" /></svg></div>
        </div>
        <svg {...PART}><g clipPath={`url(#${id}open)`}>
          <g data-part="phoneArm">{FOREARM}</g>
          <g data-part="phone"><g transform="translate(-79 -53)">
            <path className="d-skin" d="M75.4 81C75.6 76 78 71.5 79.5 67L84.5 42.5C89 40.5 92.5 43.5 93 48 94 60 88 72 82.8 81" />
            <path className="d-phone" d="M65.5 37q0-4 4-4h4c10 2 13 10 13 18.5S83.5 68 73.5 70h-4q-4 0-4-4v-3.5q0-3.5 4-3.5h2c4-1 5.5-3.5 5.5-7.5s-1.5-6.5-5.5-7.5h-2q-4 0-4-3.5Z" />
            <path className="d-skin d-finger" d="M86.2 56l-7.6-1.2a2.2 2.2 0 0 0-.5 4.35l7.6 1.2M88 51.6l-10-1.2a2.2 2.2 0 0 0-.5 4.35l10 1.2M88.6 47.2l-10.6-1.2a2.2 2.2 0 0 0-.5 4.35l10.6 1.2M88 42.8l-9.4-1.2a2.2 2.2 0 0 0-.5 4.35l9.4 1.2" />
            <g transform="translate(80 76.5) rotate(7)"><path className="d-watch" d="M-4.6-2.6h9.2v5.2h-9.2Z" /><rect className="d-dial" x="-3.4" y="-3.7" width="6.8" height="7.4" rx="1.9" /></g>
          </g></g>
        </g></svg>
        <svg {...PART}><g clipPath={`url(#${id}open)`}>
          <g data-part="pad"><path className="d-paper" d="M33 84.5 62 82l6 20-33 3Z" /><path data-part="scribble" className="d-scribble" pathLength="1" d="M40 90q1.5-2 3 0t3-.3 3 0 3-.3 3 0 3-.4" /></g>
          <g data-part="arm">{FOREARM}</g>
          <g data-part="hand">
            <path data-part="thumbBack" className="d-skin" />
            <path className="d-skin d-flat" d="M-3.6 1.5C-3.8-3-6.2-5-6.1-10.2Q0-13.5 6-10.5C6.1-6 3.8-3 3.6 1.5Z" />
            <path d="M-3.6 1C-3.8-3-6.2-5-6.1-10.2M6-10.5C6.1-6 3.8-3 3.6 1" />
            <path data-part="crease" className="d-soft" d="M-4-6.3q3-2.2 7.6-.6M1.8-.5q-1-3 .8-5" />
            <g data-part="shaker"><g transform="translate(0 -12) scale(-1 1) rotate(-74) scale(.84) translate(-45.3 -78)"><path className="d-steel" d="M37.5 67h17l-1.5 21q-.3 3-3 3h-8q-2.7 0-3-3Z" /><path className="d-gleam" d="M41.3 70.5l1 16" /><path className="d-lidcap" d="M36.3 62q0-2 2-2h15.4q2 0 2 2v5H36.3ZM42 60l.8-3.7h6.4L50 60Z" /></g></g>
            <path data-part="pinky" className="d-skin d-finger" /><path data-part="ring" className="d-skin d-finger" /><path data-part="middle" className="d-skin d-finger" />
            <g data-part="pencil"><g transform="translate(-6.5 -18.9) rotate(29)"><path className="d-lead" d="M4.5-1.9H19v3.8H4.5Z" /><path className="d-eraser" d="M19-1.9h2.2q1.6 0 1.6 1.9T21.2 1.9H19Z" /><path className="d-nib" d="M0 0 4.5-1.9v3.8Z" /></g></g>
            <path data-part="index" className="d-skin d-finger" />
            <path data-part="thumbFront" className="d-skin" />
          </g>
        </g></svg>
      </div>
      {/* The near side of the frame, in front of his arms. */}
      <svg {...PART}><path className="d-rim" d="M6.9 66A46 46 0 0 0 93.1 66" /></svg>
      <svg {...PART} className="doodle-note"><path d="M8 22V10l9-2v11" /><ellipse cx="5.5" cy="22.5" rx="3" ry="2.3" /><ellipse cx="14.5" cy="19.5" rx="3" ry="2.3" /></svg>
      <span className="doodle-thought"><span /><span /><span /></span>
    </div>
  );
}
