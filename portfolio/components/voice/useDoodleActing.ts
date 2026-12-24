import { useLayoutEffect, type RefObject } from 'react';
import { BITS, PHASE_POSES, REPERTOIRE, SETTLED_BITS, SIP_TILT, type DoodleBit, type DoodlePose } from '@/components/voice/doodlePoses';
import type { DoodleRig } from '@/components/voice/doodleRig';
import { subscribeVoiceMouth } from '@/lib/voiceAudio';
import type { VoiceAgentPhase } from '@/lib/voiceAgentProtocol';

const SETTLED_MS = 6000;
const between = (low: number, high: number) => low + Math.random() * (high - low);

/**
 * Decides what he does and when: the pose for the call phase, blinks, glances, gestures while he talks, and the odd sip or
 * hum while he listens. It only picks poses every second or so; the rig does the moving.
 */
export function useDoodleActing(rootRef: RefObject<HTMLElement | null>, rig: DoodleRig, phase: VoiceAgentPhase, reducedMotion: boolean): void {
  useLayoutEffect(() => {
    const root = rootRef.current;
    const base = PHASE_POSES[phase];
    const greeting = phase === 'speaking' && !rig.greeted;
    if (greeting) rig.greeted = true;
    rig.pose(base);
    if (!root || reducedMotion) return;

    const timers = new Set<ReturnType<typeof setTimeout>>();
    const after = (ms: number, run: () => void) => {
      const timer = setTimeout(() => { timers.delete(timer); run(); }, ms);
      timers.add(timer);
    };
    const bits = REPERTOIRE[phase];
    const started = performance.now();
    let pointer: { x: number; y: number } | null = null;
    let last: DoodleBit | null = null;

    const hold = (pose: DoodlePose) => rig.pose({ held: pose.held ?? base.held, to: { ...base.to, ...pose.to } });
    // The eyes get there first and the head follows part of the way, with a blink on the way if it is far.
    const look = (x: number, y: number) => {
      if (Math.abs(x) > 0.6) rig.blink();
      hold({ to: { eyeX: x, eyeY: y } });
      after(110, () => hold({ to: { eyeX: x, eyeY: y, faceX: x * 0.7, faceY: y * 0.6, headTurn: x * 2.6 } }));
    };
    const blink = () => {
      rig.blink();
      if (Math.random() < 0.18) after(330, () => rig.blink());
      after(between(2000, 5400), blink);
    };
    const act = (bit: DoodleBit) => {
      last = bit;
      root.dataset.bit = bit;
      let ms: number = BITS[bit].ms;
      if (bit === 'look') look(between(-1, 1), between(-0.7, 0.6));
      else if (bit === 'page' && pointer) {
        const box = root.getBoundingClientRect();
        const dx = pointer.x - box.x - box.width / 2;
        const dy = pointer.y - box.y - box.height / 2;
        const reach = Math.max(Math.hypot(dx, dy), box.width);
        look(dx / reach, dy / reach);
      } else {
        hold(BITS[bit]);
        if (bit === 'nod') {
          after(ms, () => hold({}));
          after(ms * 2, () => hold({ to: { headY: 2.4, faceY: 0.5 } }));
          ms *= 3;
        }
        if (bit === 'sip') {
          after(ms, () => hold(SIP_TILT));
          after(ms + 1100, () => hold(BITS.sip));
          ms += 1700;
        }
      }
      after(ms, () => {
        delete root.dataset.bit;
        rig.pose(base);
        after(phase === 'speaking' ? between(500, 1800) : between(700, 2400), next);
      });
    };
    const next = () => {
      const settled = performance.now() - started > SETTLED_MS;
      const choices = bits!.filter((bit) => bit !== last && (settled || !SETTLED_BITS.includes(bit)) && (bit !== 'page' || pointer));
      act(choices[Math.floor(Math.random() * choices.length)]!);
    };
    const onPointer = (event: PointerEvent) => { pointer = { x: event.clientX, y: event.clientY }; };

    const unsubscribe = subscribeVoiceMouth(rig.wake);
    if (phase !== 'exiting') after(between(500, 2000), blink);
    if (bits) {
      if (greeting) after(250, () => act('hello'));
      else after(phase === 'speaking' ? between(250, 900) : between(600, 1600), next);
      window.addEventListener('pointermove', onPointer, { passive: true });
      window.addEventListener('pointerdown', onPointer, { passive: true });
    }
    return () => {
      timers.forEach(clearTimeout);
      unsubscribe();
      window.removeEventListener('pointermove', onPointer);
      window.removeEventListener('pointerdown', onPointer);
      delete root.dataset.bit;
    };
  }, [rootRef, rig, phase, reducedMotion]);
}
