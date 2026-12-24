import { useEffect, type RefObject } from 'react';
import type { VoiceAgentPhase } from '@/lib/voiceAgentProtocol';

/** Things he does of his own accord, with how long each lasts. voice-doodle.css draws them from `data-bit`. */
const BITS = { look: 1500, page: 2000, brow: 1100, tilt: 1900, nod: 800, grin: 1500, watch: 1500, hum: 2800, sip: 2600 } as const;
export type DoodleBit = keyof typeof BITS;

/** What he may do in each phase; a repeated entry is likelier. The other phases have a pose of their own to hold. */
const REPERTOIRE: Partial<Record<VoiceAgentPhase, readonly DoodleBit[]>> = {
  idle: ['look', 'look', 'page', 'page', 'brow', 'tilt', 'nod', 'grin', 'watch', 'hum', 'sip'],
  listening: ['look', 'look', 'page', 'page', 'brow', 'tilt', 'nod', 'nod', 'grin', 'hum', 'sip'],
  speaking: ['look', 'page', 'brow', 'tilt', 'nod'],
  connecting: ['look', 'watch', 'brow'],
};
/** He settles in before the ones that need a prop. */
const PROPS: readonly DoodleBit[] = ['sip', 'hum'];
const PROPS_AFTER_MS = 6000;

const BLINK_MS = 120;
const between = (low: number, high: number) => low + Math.random() * (high - low);

/**
 * Keeps him alive between lines: he blinks, looks around, glances at the visitor's pointer, nods along, hums, or takes a
 * sip. Two timers set attributes and a gaze every second or two and CSS transitions do the rest, so nothing runs per
 * frame.
 */
export function useDoodleIdle(rootRef: RefObject<HTMLElement | null>, phase: VoiceAgentPhase, reducedMotion: boolean): void {
  useEffect(() => {
    const root = rootRef.current;
    if (!root || reducedMotion || phase === 'error' || phase === 'exiting') return;
    const bits = REPERTOIRE[phase];
    const started = performance.now();
    let pointer: { x: number; y: number } | null = null;
    let last: DoodleBit | null = null;
    let bitTimer: ReturnType<typeof setTimeout> | undefined;
    let blinkTimer: ReturnType<typeof setTimeout> | undefined;

    const look = (x: number, y: number) => {
      root.style.setProperty('--look-x', x.toFixed(2));
      root.style.setProperty('--look-y', y.toFixed(2));
    };
    const rest = () => {
      delete root.dataset.bit;
      root.style.removeProperty('--look-x');
      root.style.removeProperty('--look-y');
    };
    const blink = (again = Math.random() < .2) => {
      root.dataset.blink = '';
      blinkTimer = setTimeout(() => {
        delete root.dataset.blink;
        blinkTimer = setTimeout(() => blink(again ? false : undefined), again ? BLINK_MS : between(1800, 5200));
      }, BLINK_MS);
    };
    const act = () => {
      const settled = performance.now() - started > PROPS_AFTER_MS;
      const choices = bits!.filter((bit) => bit !== last && (settled || !PROPS.includes(bit)) && (bit !== 'page' || pointer));
      const bit = choices[Math.floor(Math.random() * choices.length)]!;
      last = bit;
      root.dataset.bit = bit;
      if (bit === 'look') look(between(-1, 1), between(-.7, .5));
      if (bit === 'page' && pointer) {
        const box = root.getBoundingClientRect();
        const dx = pointer.x - box.x - box.width / 2;
        const dy = pointer.y - box.y - box.height / 2;
        const reach = Math.max(Math.hypot(dx, dy), box.width);
        look(dx / reach, dy / reach);
      }
      bitTimer = setTimeout(() => {
        rest();
        bitTimer = setTimeout(act, between(500, 2200));
      }, BITS[bit]);
    };
    const onPointer = (event: PointerEvent) => { pointer = { x: event.clientX, y: event.clientY }; };

    blinkTimer = setTimeout(blink, between(900, 2500));
    if (bits) {
      bitTimer = setTimeout(act, between(500, 1400));
      window.addEventListener('pointermove', onPointer, { passive: true });
      window.addEventListener('pointerdown', onPointer, { passive: true });
    }
    return () => {
      clearTimeout(bitTimer);
      clearTimeout(blinkTimer);
      window.removeEventListener('pointermove', onPointer);
      window.removeEventListener('pointerdown', onPointer);
      delete root.dataset.blink;
      rest();
    };
  }, [rootRef, phase, reducedMotion]);
}
