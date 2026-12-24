import { useEffect, type RefObject } from 'react';
import { VOICE_DOODLE_TOKENS as T } from '@/lib/designTokens';
import { getVoicePlaybackLevel, subscribeVoicePlaybackLevel } from '@/lib/voiceAudio';

interface DoodleParts {
  headRef: RefObject<HTMLElement | null>;
  browsRef: RefObject<HTMLElement | null>;
  /** The closed mouths, hidden while he talks. */
  mouthRef: RefObject<HTMLElement | null>;
  talkRef: RefObject<SVGSVGElement | null>;
}

/** Opens his mouth, nods his head and lifts his brows with the agent's voice. The loop runs only while it is audible. */
export function useDoodleVoice({ headRef, browsRef, mouthRef, talkRef }: DoodleParts, reducedMotion: boolean): void {
  useEffect(() => {
    const head = headRef.current;
    const brows = browsRef.current;
    const mouth = mouthRef.current;
    const talk = talkRef.current;
    if (!head || !brows || !mouth || !talk || reducedMotion) return;
    let target = 0;
    let smoothed = 0;
    let written = 0;
    let frame = 0;
    let last = 0;
    const write = (value: number) => {
      const loud = Math.min(1, value * T.mouthGain);
      talk.style.transform = value ? `scaleY(${T.mouthRest + loud * (1 - T.mouthRest)})` : '';
      talk.style.opacity = value ? '1' : '';
      mouth.style.opacity = value ? '0' : '';
      head.style.transform = value ? `translateY(${loud * T.nod * 100}%)` : '';
      brows.style.transform = value ? `translateY(${loud * T.browLift * -100}%)` : '';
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
  }, [headRef, browsRef, mouthRef, talkRef, reducedMotion]);
}
