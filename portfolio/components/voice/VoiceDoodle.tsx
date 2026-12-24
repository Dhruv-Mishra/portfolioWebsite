"use client";

import { useId, useRef } from 'react';
import { useDoodleIdle } from '@/components/voice/useDoodleIdle';
import { useDoodleVoice } from '@/components/voice/useDoodleVoice';
import { cn } from '@/lib/utils';
import type { VoiceAgentPhase } from '@/lib/voiceAgentProtocol';
import './voice-doodle.css';

interface VoiceDoodleProps {
  phase: VoiceAgentPhase;
  reducedMotion: boolean;
  size?: 'hero' | 'dock';
}

const PART = { viewBox: '0 0 100 100', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

/**
 * AI Dhruv on the phone, drawn from a photo. voice-doodle.css gives every call phase an expression;
 * his mouth follows the agent's voice, and between lines he blinks, looks around and keeps himself busy. The parts that
 * move are separate elements, so only transform and opacity change and the drawing is never repainted.
 */
export default function VoiceDoodle({ phase, reducedMotion, size = 'hero' }: VoiceDoodleProps) {
  const clip = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const browsRef = useRef<HTMLDivElement>(null);
  const mouthRef = useRef<HTMLDivElement>(null);
  const talkRef = useRef<SVGSVGElement>(null);
  useDoodleVoice({ headRef, browsRef, mouthRef, talkRef }, reducedMotion);
  useDoodleIdle(rootRef, phase, reducedMotion);

  return (
    <div ref={rootRef} data-phase={phase} data-size={size} className={cn('voice-doodle', size === 'hero' ? 'size-44 md:size-56' : 'size-16 md:size-18')} aria-hidden>
      {/* Sound going out while he talks and coming in while he listens. */}
      <svg {...PART} className="doodle-wave"><path d="M-4 38q-6 12 0 24M104 38q6 12 0 24" /></svg>
      <svg {...PART} className="doodle-wave"><path d="M-11 32q-10 18 0 36M111 32q10 18 0 36" /></svg>
      <div className="doodle-sketch">
        <svg {...PART}>
          <clipPath id={clip}><circle cx="50" cy="50" r="46" /></clipPath>
          <circle className="d-paper" cx="50" cy="50" r="46" /><g clipPath={`url(#${clip})`}><path className="d-shirt" d="M-2 108C0 93 8 87 20 83.500 26 81.500 30 79.500 33 76h32c3 3.500 7 5.500 13 7.500 12 3.500 20 9.500 22 24.500Z" /><path className="d-fold" d="M16 93q3 5 3 12M82 93q-3 5-3 12" /><path className="d-skin" d="M36 58v14c0 3-2.200 5-5 6.500 3.500 6.500 10 10 18 10s14.500-3.500 18-10c-2.800-1.500-5-3.500-5-6.500V58Z" /><path className="d-shade" d="M36 64c3 8 8.500 12.500 13 12.500S59 72 62 64v8.500c-2.500 6-7 9-13 9s-10.500-3-13-9Z" /><path className="d-soft" d="M42.500 86.500q2.500-.8 4 1M55.500 86.500q-2.500-.8-4 1" /><path className="d-collar" d="M31.500 76.200C33.500 83 40 88 49 88s15.500-5 17.500-11.800l3 1.600C67.500 86.500 59.500 91.500 49 91.500S30.500 86.500 28.500 77.800Z" /></g>
        </svg>
        <div ref={headRef} className="doodle-head">
          <svg {...PART} className="doodle-skull"><path className="d-skin" d="M32.500 45c-4.300-2.300-5.700 1-5 5.300.7 4 2.500 7 5.800 6M65.500 45c4.300-2.300 5.700 1 5 5.300-.7 4-2.500 7-5.800 6" /><path className="d-soft" d="M29.800 48.500q.9 1.800.9 4.300M68.200 48.500q-.9 1.800-.9 4.300" /><path className="d-skin" d="M32 36c-.5 8-.4 14.500.3 19.300.4 3.400 1.300 6.400 2.900 8.900 1.900 3 4.500 6 7.300 8.200 1.700 1.400 3.900 2.100 6.500 2.100s4.800-.7 6.500-2.100c2.800-2.200 5.400-5.200 7.300-8.200 1.600-2.500 2.500-5.500 2.900-8.900.7-4.800.8-11.300.3-19.300-2-10-32-10-34 0Z" /><path className="d-shade" d="M66 36c.5 8 .4 14.500-.3 19.300-.4 3.400-1.300 6.400-2.900 8.900-1.900 3-4.500 6-7.300 8.200-1.700 1.400-3.900 2.100-6.500 2.100 4.300-1.500 7.500-4.500 9.200-8.500 1.500-3.700 4-6.500 4.600-11 .5-5 .4-12-1.300-17Z" /><path className="d-hollow" d="M32.800 57c3 1.300 5.400 3.700 6.300 6.800.7 2.700 2 5.700 3.800 8.700-3-2.300-5.700-5.300-7.700-8.300-1.300-2-2-4.400-2.400-7.200Z" /><path className="d-stubble" d="M37 66.500c3 2 7.500 3.300 12 3.300s9-1.300 12-3.300c-1.700 2.200-3.600 4.300-5.500 5.900-1.700 1.400-3.900 2.100-6.500 2.100s-4.800-.7-6.500-2.100c-1.900-1.600-3.800-3.700-5.500-5.900Z" /><path className="d-fade" d="M29.600 30c-.5 6 .2 11.500 2.200 17l1.700-.3c-.3-4 .2-7 1.700-10ZM68.400 30c.5 6-.2 11.500-2.200 17l-1.700-.3c.3-4-.2-7-1.700-10Z" /><path className="d-hair" d="M31 41c-1.900-3-2.900-6.300-2.800-9.500-1.500-2.500-1.300-5.900.4-8.100-.3-3.200 1.700-5.900 4.700-6.700.9-2.800 4.100-4.500 7.100-3.900 2.300-1.900 6.200-2.200 8.900-.9 2.900-1.200 7-.3 9.100 2 3.300.2 6.200 2.700 6.800 5.900 2.700 1.500 4.200 4.900 3.500 8 1.200 4.500.4 8.900-1.700 13.200-.4-1.900-1-3.500-2.200-4.800-1.700.4-3.300.1-4.600-.9-2.200 1.500-5 1.900-7.300 1-1.500 2-4.300 3-7.200 2.400l.4-1.300c-2.300.5-4.600-.1-6.400-1.500-1.500 1.400-3.900 1.400-5.700 1.800-1.300.9-2.300 1.900-3 3.300Z" /><path className="d-sheen" d="M31.500 26q1-4 4.500-6.500M35.800 29q1.300-5.500 6-8.500M41.500 29q2-5 7-7.500M48 28.500q3-4.800 8-5M55 29q3.200-3 7-2M40 16.800q3.500-1.800 7-.8M51.500 16q4.200-.3 7 2.200M61.500 21q2.600 1.200 3.600 4.200M38.500 33.500q2-1.700 4.500-1.700M58 32.800q2-1 4-.6" /></svg>
          <div className="doodle-features">
            <svg {...PART} className="doodle-eyes"><path className="d-white" d="M35.500 48.300c2.200-3 7-3.100 9.500.2-2.600 2.300-7 2.400-9.500-.2ZM62.500 48.300c-2.200-3-7-3.100-9.500.2 2.600 2.300 7 2.400 9.500-.2Z" /><path className="d-lid" d="M34.800 48.400c2.400-3.500 7.700-3.600 10.500.2M63.200 48.400c-2.400-3.500-7.700-3.600-10.500.2" /></svg>
            <svg {...PART} className="doodle-pupils"><circle className="d-iris" cx="40.500" cy="47.900" r="2.300" /><circle className="d-iris" cx="57.500" cy="47.900" r="2.300" /><circle className="d-glint" cx="41.300" cy="47.100" r=".75" /><circle className="d-glint" cx="58.300" cy="47.100" r=".75" /></svg>
            <svg {...PART} className="doodle-eyes-shut"><path className="d-lid" d="M35.200 48q4.900 3.800 9.800.4M62.800 48q-4.900 3.800-9.800.4" /></svg>
            <svg {...PART} className="doodle-eyes-happy"><path className="d-lid" d="M35.500 49.500q4.700-4.700 9.500 0M53 49.500q4.700-4.700 9.500 0" /></svg>
            <svg {...PART} className="doodle-eyes-crossed"><path className="d-lid" d="m37 45.500 6.500 5.500m0-5.500L37 51M54.500 45.500l6.500 5.500m0-5.500-6.500 5.500" /></svg>
            <div ref={browsRef} className="doodle-brows">
              <svg {...PART} className="doodle-brow-left"><path className="d-brow" d="M34.800 42.300c3-2.500 7-2.300 11 .2l-.4 2.100c-3.600-1.700-7-2.100-10.300-1.300Z" /></svg>
              <svg {...PART} className="doodle-brow-right"><path className="d-brow" d="M63.200 42.300c-3-2.500-7-2.300-11 .2l.4 2.100c3.600-1.700 7-2.100 10.300-1.300Z" /></svg>
            </div>
            <svg {...PART} className="doodle-nose"><path className="d-soft" d="M51.300 47.500c.4 3.500 1.500 6 1.600 8.500" /><path className="d-nostril" d="M45.300 56.800q-1 1.800.9 2.100 2.800 1.500 5.600 0 1.900-.3.900-2.100" /></svg>
            <div ref={mouthRef} className="doodle-mouths">
              <svg {...PART} className="doodle-smile"><path className="d-lips" d="M43.700 65.200q5.300 1.900 10.700-.2-1.700 4.200-5.400 4.200t-5.300-4Z" /><path className="d-line" d="M41.700 63.900q7.300 3.500 14.700-.4" /><path className="d-soft" d="M40.500 62.500q-.7 1 0 2.300M57.300 62q.9 1.100.3 2.500" /></svg>
              <svg {...PART} className="doodle-grin"><path className="d-teeth" d="M41.300 62.700q7.700 2.300 15.400 0-1 6.700-7.700 6.700t-7.700-6.700Z" /><path className="d-soft" d="M40 61q-.8 1.300 0 2.700M58 61q.8 1.300 0 2.700" /></svg>
              <svg {...PART} className="doodle-hmm"><path className="d-line" d="M45 65.600q4.500-2 8.800-.6" /><path className="d-soft" d="M55.200 63.300q1.200 1.500.4 3" /></svg>
              <svg {...PART} className="doodle-whistle"><ellipse className="d-cavity" cx="49" cy="65.300" rx="2.200" ry="2.500" /></svg>
              <svg {...PART} className="doodle-tongue"><path className="d-tongue" d="M51.500 65.700q.7 4 3 3.600t1.600-4.700Z" /><path className="d-line" d="M43 64.700q6.500 2.500 13.300-.4" /></svg>
              <svg {...PART} className="doodle-frown"><path className="d-line" d="M43.500 67q5.500-4 11 0" /></svg>
            </div>
            <svg {...PART} ref={talkRef} className="doodle-talk"><path className="d-cavity" d="M43 63.300q6-1.500 12 0 0 7.200-6 7.200t-6-7.200Z" /><path className="d-teeth" d="M44.300 63.900q4.700-.9 9.400 0l-.7 1.700q-4 .6-8 0Z" /><path className="d-tongue" d="M46 69q3-2.300 6 0-1.300 1.300-3 1.300t-3-1.300Z" /></svg>
          </div>
          <svg {...PART} className="doodle-call"><g clipPath={`url(#${clip})`}><path className="d-skin" d="M67.800 94c.6-10 2.700-18 5.200-24.500l8.200 1c.8 7.500 1.300 15 .8 24Z" /><path className="d-shirt" d="M64 106c.3-7 1-11.500 2.300-15.500q8.500-2.500 17 .5c1.200 5 1.400 10 1.200 15Z" /><path className="d-fold" d="M66.500 94.500q8-2 16.500.3" /><path className="d-watch" d="m69.700 82.500.9-4.500 11.700 1-.4 4.700Z" /><rect className="d-dial" x="72.300" y="76.800" width="7" height="7" rx="1.900" transform="rotate(5 76 80)" /></g><path className="d-phone" d="M65.500 37q0-4 4-4h4c10 2 13 10 13 18.500S83.500 68 73.500 70h-4q-4 0-4-4v-3.500q0-3.500 4-3.500h2c4-1 5.500-3.500 5.500-7.500s-1.500-6.500-5.500-7.500h-2q-4 0-4-3.500Z" /><path className="d-skin" d="M72.500 71c-1.500-3 .5-6 3-7.500l8-5.500c3-1.500 5 1.500 2.800 3.500 2.500.2 2.800 3.300.7 4.500 1.500 1 1 3.500-1 4-2 3-5 4.500-8 4.500s-4.500-1.500-5.500-3.500Z" /><path className="d-soft" d="m86 61.500-5 3.500M87 66l-4.500 2.500" /></svg>
        </div>
        <svg {...PART} className="doodle-dropped"><path className="d-phone" d="M65.500 37q0-4 4-4h4c10 2 13 10 13 18.500S83.500 68 73.500 70h-4q-4 0-4-4v-3.500q0-3.500 4-3.500h2c4-1 5.500-3.500 5.500-7.500s-1.500-6.500-5.500-7.500h-2q-4 0-4-3.500Z" /></svg>
        <svg {...PART} className="doodle-shaker"><path className="d-steel" d="M37.500 67h17l-1.500 21q-.3 3-3 3h-8q-2.700 0-3-3Z" /><path className="d-gleam" d="M41.300 70.500l1 16" /><path className="d-lidcap" d="M36.300 62q0-2 2-2h15.400q2 0 2 2v5H36.300ZM42 60l.8-3.700h6.400L50 60Z" /><path className="d-skin" d="M53.500 72.500c3.800-2 6.700-.3 6.200 2.200 1.600 1.300 1.200 3.700-.3 4.300 1 1.900-.2 3.900-2.100 4.100.2 2.200-3.300 2.900-5 1.400Z" /></svg>
        <svg {...PART} viewBox="-6 -1 100 100" className="doodle-hand"><path className="d-shirt" d="M65.500 107l2-15h15l3.500 15Z" /><path className="d-skin" d="M69.500 93c0-7 1.500-11.500 2-16-4-2-6-6-7-9-.8-2.500 2-3.500 3.500-1.500l3 4L69.500 56c-.5-3 3-3.500 3.800-.8l2 8 .7-10c.2-3 3.800-2.800 3.900.1l.2 10 3-8c1-2.600 4.300-1.500 3.700 1.200l-2.200 9 3.600-4.500c1.800-2 4.300-.2 3 2.200-3 6-5 10-8.500 13.300-.6 4.500-.9 9-1 16.500Z" /><path className="d-watch" d="m69.800 90 .5-4.700 11.900.2-.2 4.800Z" /></svg>
        <svg {...PART} className="doodle-pencil"><path d="M6 97h17" /><path className="d-lead" d="m13 95 2-8 15-15 6 6-15 15Z" /><path className="d-skin" d="M22 88c-3-3 0-7 3-6l7 1c4 1 5 5 4 9l-3 8H22c-2-4-2-8 0-12Z" /></svg>
        <svg {...PART} className="doodle-note"><path d="M8 22V10l9-2v11" /><ellipse cx="5.500" cy="22.500" rx="3" ry="2.300" /><ellipse cx="14.500" cy="19.500" rx="3" ry="2.300" /></svg>
        <span className="doodle-thought"><span /><span /><span /></span>
      </div>
    </div>
  );
}
