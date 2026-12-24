import {
  getAudioCategoryVolumeSync, getMasterVolumeSync,
  setMasterVolumeImperative, subscribeAudioCategoryVolume,
} from '@/hooks/useStickers';
import {
  type AudioEngine, ROOM_SECONDS, createFilteredNoise, createTone,
  ensureAudioEngine, fadeOutParam, holdAudioActive, holdParam,
  humanize, perceptualGain, releaseAudioActive, resetAudioEngine, scheduleIdleSuspend,
} from '@/lib/audioEngine';
import { canWarmNoncriticalAssets } from '@/lib/networkHints';

/**
 * Sitewide sound manager built on the shared Web Audio engine (lib/audioEngine.ts).
 * All UI sounds are instant, 0 KB procedural physical-modeling foley harmonized in
 * D major pentatonic (D, E, F#, A, B). Optional easter-egg music/ambience (disco
 * tracks and matrix rain) loads on demand via Web Audio buffers.
 */

export type SoundId =
  | 'page-flip' | 'chat-send' | 'chat-receive' | 'terminal-click'
  | 'sticker-ding' | 'superuser-fanfare' | 'theme-dark' | 'theme-light'
  | 'button-click' | 'feedback-sent' | 'guestbook-submit'
  | 'modal-open' | 'modal-close' | 'card-flip' | 'toggle-on' | 'toggle-off'
  | 'pin-off' | 'pin-on' | 'tape-off' | 'tape-on' | 'clip-off' | 'clip-on'
  | 'disco-start' | 'disco-loop' | 'disco-track-1' | 'disco-track-2'
  | 'disco-track-3' | 'disco-track-switch' | 'matrix';

const SUPERUSER_WAVE_IDS: ReadonlyArray<SoundId> = Object.freeze([
  'disco-start', 'disco-loop', 'disco-track-1', 'disco-track-2',
  'disco-track-3', 'disco-track-switch', 'matrix',
]);

const VOLUMES: Readonly<Record<SoundId, number>> = Object.freeze({
  'button-click': 0.08, 'page-flip': 0.065, 'theme-dark': 0.075, 'theme-light': 0.075,
  'modal-open': 0.055, 'modal-close': 0.05, 'card-flip': 0.06,
  'toggle-on': 0.05, 'toggle-off': 0.045, 'pin-off': 0.07, 'pin-on': 0.075, 'tape-off': 0.21,
  'tape-on': 0.05, 'clip-off': 0.16, 'clip-on': 0.065,
  'chat-send': 0.065, 'chat-receive': 0.06, 'terminal-click': 0.04, 'guestbook-submit': 0.07,
  'feedback-sent': 0.08, 'sticker-ding': 0.09, 'superuser-fanfare': 0.12, 'disco-start': 0.1,
  'disco-loop': 0.28, 'disco-track-1': 0.28, 'disco-track-2': 0.28, 'disco-track-3': 0.28,
  'disco-track-switch': 0.34, 'matrix': 0.08,
});

const DEBOUNCE_MS: Readonly<Record<SoundId, number>> = Object.freeze({
  'page-flip': 250, 'chat-send': 80, 'chat-receive': 80, 'terminal-click': 40,
  'sticker-ding': 150, 'superuser-fanfare': 500, 'theme-dark': 250, 'theme-light': 250,
  'button-click': 80, 'feedback-sent': 400, 'guestbook-submit': 400, 'modal-open': 200,
  'modal-close': 200, 'card-flip': 200, 'toggle-on': 60, 'toggle-off': 60, 'pin-off': 80,
  'pin-on': 80, 'tape-off': 80, 'tape-on': 80, 'clip-off': 80, 'clip-on': 80, 'disco-start': 1500,
  'disco-loop': 0, 'disco-track-1': 0, 'disco-track-2': 0, 'disco-track-3': 0,
  'disco-track-switch': 0, 'matrix': 0,
});

const PREEMPT_FADE_SEC = 0.03;
const PREEMPT_STOP_LEAD_SEC = 0.005;
const LOOP_FADE_IN_SEC = 0.12;
const LOOP_FADE_OUT_SEC = 0.3;

interface SfxChannel { engine: AudioEngine; master: GainNode; wetMaster: GainNode | null }
interface OneShotHandle {
  gain: GainNode; sources: AudioScheduledSourceNode[]; nodes: AudioNode[];
  token: number; preempted: boolean; endTime: number;
}
interface CompletionHandle { source: AudioBufferSourceNode; gain: GainNode; resolve: (done: boolean) => void }
interface LoopHandle { id: SoundId; src: AudioBufferSourceNode; gain: GainNode; stopping: boolean }

let channel: SfxChannel | null = null;
let muted = false;
let masterVolume = 1;
let siteSfxVolume = 1;
let volumeUnsubscribe: (() => void) | null = null;
let activeOneShot: OneShotHandle | null = null;
let oneShotToken = 0;
let activeCompletion: CompletionHandle | null = null;
let superuserWaveScheduled = false;
let superuserWavePending = false;

const lastPlayedAt: Partial<Record<SoundId, number>> = {};
const endedSources = new WeakSet<AudioScheduledSourceNode>();
const bufferCache = new Map<SoundId, AudioBuffer>();
const warmupAttempted = new Set<SoundId>();
const warmupInflight = new Set<SoundId>();
const warmupTasks = new Map<SoundId, Promise<boolean>>();
const bufferReadySubscribers = new Map<SoundId, Array<() => void>>();
const loopRegistry = new Map<SoundId, LoopHandle>();

const midiToHz = (midi: number): number => 440 * Math.pow(2, (midi - 69) / 12);
const isTabHidden = (): boolean => typeof document !== 'undefined' && document.visibilityState === 'hidden';
const currentMasterGain = (): number => (muted ? 0 : perceptualGain(masterVolume * siteSfxVolume));

function rampMasterGain(target: number): void {
  if (!channel) return;
  const now = channel.engine.ctx.currentTime;
  for (const node of [channel.master, channel.wetMaster]) {
    if (!node) continue;
    holdParam(node.gain, now);
    try { node.gain.linearRampToValueAtTime(target, now + 0.06); } catch { /* ignore */ }
  }
}

function ensureChannel(): SfxChannel | null {
  const eng = ensureAudioEngine();
  if (!eng) return null;
  if (channel && channel.engine === eng) return channel;

  if (!volumeUnsubscribe && typeof window !== 'undefined') {
    masterVolume = getMasterVolumeSync();
    siteSfxVolume = getAudioCategoryVolumeSync('siteSfx');
    volumeUnsubscribe = subscribeAudioCategoryVolume('siteSfx', (nextEffective) => {
      masterVolume = getMasterVolumeSync();
      siteSfxVolume = getAudioCategoryVolumeSync('siteSfx');
      rampMasterGain(muted ? 0 : perceptualGain(nextEffective));
    });
  }

  const initialGain = currentMasterGain();
  const master = eng.ctx.createGain();
  master.gain.value = initialGain;
  master.connect(eng.output);

  let wetMaster: GainNode | null = null;
  if (eng.roomSend) {
    wetMaster = eng.ctx.createGain();
    wetMaster.gain.value = initialGain;
    wetMaster.connect(eng.roomSend);
  }

  channel = { engine: eng, master, wetMaster };
  if (superuserWavePending) { superuserWavePending = false; warmupSuperuserWave(eng.ctx); }
  return channel;
}

// One-shot bundle & polite 30ms pre-emption.

function teardownHandle(h: OneShotHandle): void {
  for (const node of h.nodes) { try { node.disconnect(); } catch { /* ignore */ } }
}

function preemptActive(ch: SfxChannel): void {
  const h = activeOneShot;
  if (!h) return;
  activeOneShot = null;
  h.preempted = true;
  const now = ch.engine.ctx.currentTime;
  fadeOutParam(h.gain.gain, now, PREEMPT_FADE_SEC, 0.0001);
  for (const src of h.sources) {
    try { src.stop(now + PREEMPT_FADE_SEC + PREEMPT_STOP_LEAD_SEC); } catch { /* ignore */ }
  }
  if (typeof window !== 'undefined') {
    window.setTimeout(() => teardownHandle(h), (PREEMPT_FADE_SEC + PREEMPT_STOP_LEAD_SEC) * 1000 + 15);
  } else {
    teardownHandle(h);
  }
}

function openBundle(ch: SfxChannel, roomSend = 0): OneShotHandle {
  const bundleGain = ch.engine.ctx.createGain();
  bundleGain.gain.value = 1;
  bundleGain.connect(ch.master);
  const nodes: AudioNode[] = [bundleGain];
  if (roomSend > 0 && ch.wetMaster) {
    if (roomSend >= 0.99) {
      bundleGain.connect(ch.wetMaster);
    } else {
      const send = ch.engine.ctx.createGain();
      send.gain.value = roomSend;
      bundleGain.connect(send).connect(ch.wetMaster);
      nodes.push(send);
    }
  }
  return { gain: bundleGain, sources: [], nodes, token: ++oneShotToken, preempted: false, endTime: ch.engine.ctx.currentTime };
}

function trackTone(ch: SfxChannel, b: OneShotHandle, opts: Parameters<typeof createTone>[2]): void {
  const v = createTone(ch.engine.ctx, b.gain, opts);
  b.sources.push(v.osc);
  b.nodes.push(v.osc, v.gain);
  if (v.end > b.endTime) b.endTime = v.end;
}

function trackNoise(ch: SfxChannel, b: OneShotHandle, opts: Parameters<typeof createFilteredNoise>[3]): void {
  const v = createFilteredNoise(ch.engine.ctx, ch.engine.noise, b.gain, opts);
  b.sources.push(v.src);
  b.nodes.push(v.src, v.filter, v.gain);
  if (v.end > b.endTime) b.endTime = v.end;
}

/** Foley plays over whatever is sounding and cleans up after its last source; it neither cuts others off nor is cut off. */
function installLayer(h: OneShotHandle, hasRoom: boolean): void {
  let left = h.sources.length;
  for (const src of h.sources) src.onended = (): void => { if (--left === 0) teardownHandle(h); };
  scheduleIdleSuspend(h.endTime + (hasRoom ? ROOM_SECONDS : 0));
}

function installActiveOneShot(ch: SfxChannel, h: OneShotHandle, hasRoom: boolean): void {
  if (activeOneShot) preemptActive(ch);
  activeOneShot = h;
  for (const src of h.sources) {
    src.onended = (): void => {
      endedSources.add(src);
      if (activeOneShot && activeOneShot.token === h.token && !activeOneShot.preempted) {
        if (h.sources.every((s) => endedSources.has(s))) { activeOneShot = null; teardownHandle(h); }
      }
    };
  }
  scheduleIdleSuspend(h.endTime + (hasRoom ? ROOM_SECONDS : 0));
}

// Musical helpers (D major pentatonic: D, E, F#, A, B).

function marimbaNote(ch: SfxChannel, b: OneShotHandle, midi: number, at: number, peak: number, tau = 0.2, attackSec = 0.012): void {
  const hz = humanize(midiToHz(midi), 0.004);
  trackTone(ch, b, { freq: hz, type: 'sine', at, peak, attackSec, tau });
  trackTone(ch, b, { freq: hz * 2, type: 'sine', at, peak: peak * 0.22, attackSec: Math.min(attackSec, 0.008), tau: tau * 0.38 });
}

function bellNote(ch: SfxChannel, b: OneShotHandle, midi: number, at: number, peak: number, tau = 0.24): void {
  const hz = midiToHz(midi);
  trackTone(ch, b, { freq: hz, type: 'sine', at, peak, attackSec: 0.005, tau });
  trackTone(ch, b, { freq: hz * 2, type: 'triangle', at, peak: peak * 0.24, attackSec: 0.004, tau: tau * 0.5 });
  trackTone(ch, b, { freq: hz * 3, type: 'sine', at, peak: peak * 0.08, attackSec: 0.003, tau: tau * 0.25 });
}

/** A run of tiny snaps, as adhesive or cardboard makes when it lets go. `curve` above 1 speeds the run up toward its end. */
function crackle(ch: SfxChannel, b: OneShotHandle, at: number, seconds: number, count: number, from: number, to: number, peak: number, curve = 1): void {
  for (let i = 0; i < count; i++) {
    const x = i / (count - 1);
    const hz = humanize(from * (to / from) ** x, 0.12);
    trackNoise(ch, b, { freqStart: hz, freqEnd: hz * 0.8, q: 2.4, at: at + seconds * x ** (1 / curve), duration: 0.016, peak: humanize(peak * (0.55 + 0.45 * x), 0.25), attackSec: 0.002 });
  }
}

/** A round cartoon "pop": a short tone that jumps in pitch as a bubble does. */
function pop(ch: SfxChannel, b: OneShotHandle, from: number, to: number, at: number, peak: number, duration = 0.045): void {
  trackTone(ch, b, { freq: humanize(from), freqEnd: to, type: 'sine', at, duration, peak, attackSec: 0.003 });
}

// Procedural desk-studio foley renderers. Fastener cues are timed to their keyframes in lib/fasteners.ts.

type Renderer = (ch: SfxChannel, b: OneShotHandle, t: number, v: number) => void;

const RENDERERS: Partial<Record<SoundId, { render: Renderer; room?: number; layer?: true }>> = {
  'button-click': {
    room: 0.15,
    render(ch, b, t, v) {
      // Soft matte wooden/paper tap: 14ms bandpass tap + damped 280->140Hz sine body.
      trackNoise(ch, b, { freqStart: humanize(1350), freqEnd: humanize(1150), q: 1.8, at: t, duration: 0.014, peak: v * 0.72, attackSec: 0.002 });
      trackTone(ch, b, { freq: humanize(280), freqEnd: 140, type: 'sine', at: t, duration: 0.032, peak: v, attackSec: 0.002 });
      pop(ch, b, 420, 640, t + 0.016, v * 0.4, 0.03);
    },
  },
  'page-flip': {
    room: 0.35,
    render(ch, b, t, v) {
      // The page lifts and sweeps over, then its edge slaps down on the stack.
      trackNoise(ch, b, { freqStart: humanize(700), freqMid: humanize(2100), freqEnd: humanize(900), q: 1.2, at: t, duration: 0.2, peak: v, attackSec: 0.06 });
      trackNoise(ch, b, { freqStart: humanize(380), freqEnd: 240, q: 0.8, at: t + 0.02, duration: 0.18, peak: v * 0.5, attackSec: 0.05 });
      trackNoise(ch, b, { freqStart: humanize(1500), freqEnd: 600, q: 1, at: t + 0.2, duration: 0.045, peak: v * 0.8, attackSec: 0.002 });
      trackTone(ch, b, { freq: humanize(170), freqEnd: 90, type: 'sine', at: t + 0.2, duration: 0.05, peak: v * 0.6, attackSec: 0.003 });
    },
  },
  'theme-dark': {
    room: 1,
    render: (ch, b, t, v) => [69, 64, 62].forEach((m, i) => marimbaNote(ch, b, m, t + i * 0.105, v * (1 - i * 0.08), 0.22 + i * 0.04, 0.012)),
  },
  'theme-light': {
    room: 1,
    render: (ch, b, t, v) => [62, 69, 76].forEach((m, i) => marimbaNote(ch, b, m, t + i * 0.1, v * (0.9 + i * 0.05), 0.24 + i * 0.04, 0.012)),
  },
  'modal-open': {
    room: 0.6,
    render(ch, b, t, v) {
      trackNoise(ch, b, { freqStart: 380, freqEnd: 920, q: 1.0, at: t, duration: 0.16, peak: v, attackSec: 0.032 });
      trackTone(ch, b, { freq: midiToHz(69), type: 'sine', at: t + 0.03, peak: v * 0.32, attackSec: 0.025, tau: 0.14 });
    },
  },
  'modal-close': {
    room: 0.45,
    render(ch, b, t, v) {
      trackNoise(ch, b, { freqStart: 920, freqEnd: 320, q: 1.0, at: t, duration: 0.14, peak: v, attackSec: 0.014 });
      trackTone(ch, b, { freq: humanize(195), freqEnd: 110, type: 'sine', at: t + 0.075, duration: 0.038, peak: v * 0.5, attackSec: 0.004 });
    },
  },
  'card-flip': {
    room: 0.4,
    layer: true,
    render(ch, b, t, v) {
      // Air rushing round a turning card, a tick as it passes edge-on, and a soft landing.
      trackNoise(ch, b, { freqStart: 320, freqMid: humanize(1500), freqEnd: 420, q: 1.1, at: t + 0.04, duration: 0.42, peak: v, attackSec: 0.2 });
      trackNoise(ch, b, { freqStart: humanize(2400), freqEnd: 1700, q: 2.5, at: t + 0.27, duration: 0.018, peak: v * 0.7, attackSec: 0.002 });
      trackTone(ch, b, { freq: humanize(210), freqEnd: 120, type: 'sine', at: t + 0.46, duration: 0.06, peak: v * 0.6, attackSec: 0.004 });
    },
  },
  'pin-off': {
    room: 0.3,
    layer: true,
    render(ch, b, t, v) {
      // A squeak of the cork, then the pin pops out of it.
      trackTone(ch, b, { freq: humanize(620), freqEnd: 880, type: 'triangle', at: t + 0.08, duration: 0.09, peak: v * 0.16, attackSec: 0.03 });
      pop(ch, b, 300, 980, t + 0.18, v, 0.05);
      trackNoise(ch, b, { freqStart: 1500, freqEnd: 700, q: 1.2, at: t + 0.18, duration: 0.02, peak: v * 0.5, attackSec: 0.002 });
      trackTone(ch, b, { freq: humanize(2350), type: 'sine', at: t + 0.41, peak: v * 0.14, attackSec: 0.002, tau: 0.02 });
    },
  },
  'pin-on': {
    room: 0.3,
    layer: true,
    render(ch, b, t, v) {
      trackTone(ch, b, { freq: humanize(230), freqEnd: 78, type: 'sine', at: t + 0.28, duration: 0.07, peak: v, attackSec: 0.002 });
      trackNoise(ch, b, { freqStart: humanize(1100), freqEnd: 420, q: 1.2, at: t + 0.28, duration: 0.03, peak: v * 0.7, attackSec: 0.002 });
      // It quivers for a moment: three quick bends of one low note.
      [0.03, 0.07, 0.11].forEach((lag, i) => pop(ch, b, 330 - i * 30, 250, t + 0.28 + lag, v * (0.2 - i * 0.05), 0.04));
    },
  },
  'tape-off': {
    room: 0.25,
    layer: true,
    render(ch, b, t, v) {
      crackle(ch, b, t + 0.05, 0.08, 3, 1500, 1800, v * 0.5);
      crackle(ch, b, t + 0.15, 0.22, 15, 1700, 4200, v * 0.85, 1.6);
      trackNoise(ch, b, { freqStart: 1200, freqEnd: humanize(3600), q: 0.9, at: t + 0.15, duration: 0.23, peak: v * 0.6, attackSec: 0.15 });
    },
  },
  'tape-on': {
    room: 0.25,
    layer: true,
    render(ch, b, t, v) {
      crackle(ch, b, t + 0.07, 0.28, 9, 1500, 1100, v * 0.5);
      // Smoothed down with a thumb.
      trackNoise(ch, b, { freqStart: 900, freqEnd: 480, q: 1, at: t + 0.35, duration: 0.1, peak: v * 0.6, attackSec: 0.03 });
      trackTone(ch, b, { freq: humanize(180), freqEnd: 95, type: 'sine', at: t + 0.41, duration: 0.05, peak: v * 0.9, attackSec: 0.004 });
    },
  },
  'clip-off': {
    room: 0.25,
    layer: true,
    render(ch, b, t, v) {
      trackNoise(ch, b, { freqStart: humanize(2300), freqEnd: 1800, q: 5, at: t + 0.05, duration: 0.014, peak: v, attackSec: 0.001 });
      trackTone(ch, b, { freq: humanize(760), freqEnd: 1240, type: 'triangle', at: t + 0.09, duration: 0.07, peak: v * 0.22, attackSec: 0.004 });
      trackNoise(ch, b, { freqStart: humanize(3000), freqEnd: 2400, q: 5, at: t + 0.17, duration: 0.012, peak: v * 0.7, attackSec: 0.001 });
    },
  },
  'clip-on': {
    room: 0.3,
    layer: true,
    render(ch, b, t, v) {
      trackNoise(ch, b, { freqStart: humanize(2700), freqEnd: 1500, q: 3.5, at: t + 0.25, duration: 0.016, peak: v, attackSec: 0.001 });
      trackTone(ch, b, { freq: humanize(300), freqEnd: 130, type: 'sine', at: t + 0.25, duration: 0.045, peak: v * 0.9, attackSec: 0.002 });
      trackNoise(ch, b, { freqStart: humanize(2100), freqEnd: 1400, q: 4, at: t + 0.32, duration: 0.012, peak: v * 0.35, attackSec: 0.001 });
    },
  },
  'toggle-on': { room: 0.2, render: (ch, b, t, v) => { pop(ch, b, 330, 494, t, v * 0.8, 0.035); pop(ch, b, 494, 740, t + 0.05, v, 0.045); } },
  'toggle-off': { room: 0.2, render: (ch, b, t, v) => { pop(ch, b, 740, 494, t, v * 0.8, 0.035); pop(ch, b, 494, 330, t + 0.05, v, 0.045); } },
  'chat-send': {
    room: 0.8,
    render(ch, b, t, v) {
      marimbaNote(ch, b, 74, t, v * 0.9, 0.14, 0.008);
      marimbaNote(ch, b, 81, t + 0.075, v, 0.19, 0.008);
    },
  },
  'chat-receive': {
    room: 0.8,
    render(ch, b, t, v) {
      marimbaNote(ch, b, 81, t, v * 0.85, 0.12, 0.008);
      marimbaNote(ch, b, 76, t + 0.068, v * 0.92, 0.14, 0.008);
      marimbaNote(ch, b, 74, t + 0.136, v, 0.2, 0.009);
    },
  },
  'terminal-click': {
    room: 0.1,
    render(ch, b, t, v) {
      trackNoise(ch, b, { freqStart: humanize(1900), freqEnd: humanize(1600), q: 3.5, at: t, duration: 0.016, peak: v, attackSec: 0.002 });
      trackTone(ch, b, { freq: humanize(150), freqEnd: 95, type: 'sine', at: t, duration: 0.024, peak: v * 0.8, attackSec: 0.002 });
    },
  },
  'guestbook-submit': {
    room: 0.85,
    render(ch, b, t, v) {
      trackNoise(ch, b, { freqStart: humanize(1150), freqEnd: 1850, q: 1.4, at: t, duration: 0.09, peak: v * 0.6, attackSec: 0.01 });
      trackNoise(ch, b, { freqStart: humanize(1650), freqEnd: 950, q: 1.4, at: t + 0.085, duration: 0.09, peak: v * 0.52, attackSec: 0.01 });
      marimbaNote(ch, b, 78, t + 0.17, v * 0.88, 0.18, 0.008);
      marimbaNote(ch, b, 81, t + 0.255, v, 0.26, 0.009);
    },
  },
  'feedback-sent': {
    room: 1,
    render: (ch, b, t, v) => [74, 78, 81].forEach((m, i) => bellNote(ch, b, m, t + i * 0.065, v * (0.85 + i * 0.075), 0.28 + i * 0.04)),
  },
  'sticker-ding': {
    room: 1,
    render: (ch, b, t, v) => [81, 83, 86, 88].forEach((m, i) => bellNote(ch, b, m, t + i * 0.055, v * (0.78 + i * 0.07), 0.24 + i * 0.05)),
  },
  'superuser-fanfare': {
    room: 1,
    render(ch, b, t, v) {
      const arp = [62, 66, 69, 74, 76, 81];
      arp.forEach((m, i) => {
        const at = t + i * 0.068;
        trackTone(ch, b, { freq: midiToHz(m), type: 'sine', at, peak: v * 0.72, attackSec: 0.01, tau: 0.22 });
        trackTone(ch, b, { freq: midiToHz(m), type: 'triangle', at, peak: v * 0.24, attackSec: 0.014, tau: 0.16 });
      });
      const chordAt = t + arp.length * 0.068 + 0.02;
      [74, 78, 81, 88].forEach((m, i) => trackTone(ch, b, { freq: midiToHz(m), type: i % 2 === 0 ? 'sine' : 'triangle', at: chordAt, peak: v * 0.48, attackSec: 0.04, tau: 0.42, detune: (i - 1.5) * 3 }));
      bellNote(ch, b, 93, chordAt + 0.09, v * 0.45, 0.35);
    },
  },
  'disco-start': {
    room: 0.8,
    render(ch, b, t, v) {
      [74, 76, 78, 81, 86].forEach((m, i) => trackTone(ch, b, { freq: midiToHz(m), type: 'triangle', at: t + i * 0.055, peak: v * 0.65, attackSec: 0.008, tau: 0.16 }));
      [74, 81, 86].forEach((m, i) => trackTone(ch, b, { freq: midiToHz(m), type: 'sine', at: t + 0.29, peak: v * 0.45, attackSec: 0.02, tau: 0.36, detune: (i - 1) * 3 }));
    },
  },
  'matrix': {
    room: 0.7,
    render(ch, b, t, v) {
      trackTone(ch, b, { freq: midiToHz(38), type: 'sine', at: t, peak: v * 0.7, attackSec: 0.06, tau: 0.32 });
      trackTone(ch, b, { freq: midiToHz(45), type: 'triangle', at: t, peak: v * 0.3, attackSec: 0.08, tau: 0.28 });
    },
  },
};

// On-demand MP3 specs strictly for optional easter-egg music/ambience.

const SAMPLE_SPECS: Partial<Record<SoundId, { url: string; sampleGain: number }>> = Object.freeze({
  'disco-start':        { url: '/sounds/disco-start.mp3', sampleGain: 0.36 },
  'disco-loop':         { url: '/sounds/disco-loop.mp3?v=2', sampleGain: 0.28 },
  'disco-track-1':      { url: '/sounds/disco_mode_track_1.mp3', sampleGain: 0.28 },
  'disco-track-2':      { url: '/sounds/disco_mode_track_2.mp3', sampleGain: 0.28 },
  'disco-track-3':      { url: '/sounds/disco_mode_track_3.mp3', sampleGain: 0.28 },
  'disco-track-switch': { url: '/sounds/disco_mode_switch_tracks.mp3', sampleGain: 0.34 },
  'matrix':             { url: '/sounds/matrix.mp3', sampleGain: 0.32 },
});

function notifyBufferReady(id: SoundId): void {
  const subs = bufferReadySubscribers.get(id);
  if (!subs) return;
  bufferReadySubscribers.delete(id);
  for (const fn of subs) { try { fn(); } catch { /* ignore */ } }
}

async function warmupSound(ctx: AudioContext, id: SoundId, url: string, respectNetworkPolicy = true): Promise<boolean> {
  if (bufferCache.has(id)) return true;
  const inflight = warmupTasks.get(id);
  if (inflight) return inflight;
  if (warmupAttempted.has(id) || (respectNetworkPolicy && !canWarmNoncriticalAssets())) return false;

  const task = (async (): Promise<boolean> => {
    warmupInflight.add(id);
    warmupAttempted.add(id);
    try {
      if (typeof fetch !== 'function') return false;
      const res = await fetch(url, { cache: 'force-cache' });
      if (!res.ok) return false;
      const bytes = await res.arrayBuffer();
      if (typeof ctx.decodeAudioData !== 'function') return false;
      const decoded = await ctx.decodeAudioData(bytes).catch(() => null);
      if (decoded) { bufferCache.set(id, decoded); notifyBufferReady(id); }
      return bufferCache.has(id);
    } catch {
      return false;
    } finally {
      warmupInflight.delete(id);
      warmupTasks.delete(id);
    }
  })();
  warmupTasks.set(id, task);
  return task;
}

function warmupSuperuserWave(ctx: AudioContext): void {
  if (!canWarmNoncriticalAssets() || superuserWaveScheduled || typeof window === 'undefined') return;
  superuserWaveScheduled = true;
  const run = () => {
    if (!canWarmNoncriticalAssets()) return;
    for (const id of SUPERUSER_WAVE_IDS) {
      const sample = SAMPLE_SPECS[id];
      if (sample) void warmupSound(ctx, id, sample.url);
    }
  };
  const w = window as Window & { requestIdleCallback?: (fn: () => void, opts?: { timeout: number }) => number };
  if (typeof w.requestIdleCallback === 'function') w.requestIdleCallback(run, { timeout: 1500 });
  else window.setTimeout(run, 200);
}

// Completion & loop channels.

function cancelCompletion(): void {
  const handle = activeCompletion;
  if (!handle) return;
  activeCompletion = null;
  handle.source.onended = null;
  try { handle.source.stop(); handle.source.disconnect(); handle.gain.disconnect(); } catch { /* ignore */ }
  releaseAudioActive('completion');
  handle.resolve(false);
}

function stopLoopHandle(ch: SfxChannel | null, h: LoopHandle): void {
  if (h.stopping) return;
  h.stopping = true;
  if (!ch) { releaseAudioActive(`loop:${h.id}`); return; }
  const now = ch.engine.ctx.currentTime;
  fadeOutParam(h.gain.gain, now, LOOP_FADE_OUT_SEC, 0.0001);
  try { h.src.stop(now + LOOP_FADE_OUT_SEC + 0.02); } catch { /* ignore */ }
  releaseAudioActive(`loop:${h.id}`, now + LOOP_FADE_OUT_SEC);
  if (typeof window !== 'undefined') {
    window.setTimeout(() => { try { h.src.disconnect(); h.gain.disconnect(); } catch { /* ignore */ } }, LOOP_FADE_OUT_SEC * 1000 + 50);
  }
}

// Public API.

export interface SoundManagerDiagnostics {
  readonly buffered: ReadonlyArray<SoundId>;
  readonly inflight: ReadonlyArray<SoundId>;
  readonly attempted: ReadonlyArray<SoundId>;
  readonly initialized: boolean;
  readonly superuserWaveScheduled: boolean;
}

export interface SoundManager {
  /** Plays a cue now, or `delayMs` from now on the audio clock. */
  play(id: SoundId, delayMs?: number): boolean;
  prepareSound(id: SoundId): Promise<boolean>;
  playToCompletion(id: SoundId): Promise<boolean>;
  cancelCompletion(): void;
  startLoop(id: SoundId): boolean;
  stopLoop(id: SoundId): void;
  isLoopPlaying(id: SoundId): boolean;
  setLoopMuted(id: SoundId, muted: boolean): void;
  hasBuffer(id: SoundId): boolean;
  setMuted(next: boolean): void;
  setMasterVolume(next: number): void;
  isMuted(): boolean;
  __reset(): void;
  onBufferReady(id: SoundId, cb: () => void): () => void;
  warmupSuperuserSounds(): void;
  primeOnGesture(): void;
  readonly __debug: SoundManagerDiagnostics;
}

export const soundManager: SoundManager = {
  play(id: SoundId, delayMs = 0): boolean {
    if (muted || typeof window === 'undefined' || isTabHidden()) return false;
    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (nowMs - (lastPlayedAt[id] ?? -Infinity) < (DEBOUNCE_MS[id] ?? 80)) return false;

    const ch = ensureChannel();
    if (!ch || ch.engine.ctx.state === 'closed') return false;

    const t = ch.engine.ctx.currentTime + delayMs / 1000;
    const cached = bufferCache.get(id);
    const proc = RENDERERS[id];

    const layer = !cached && proc?.layer;

    try {
      if (!layer) preemptActive(ch);
      let bundle: OneShotHandle;
      let hasRoom = false;

      if (cached) {
        bundle = openBundle(ch, 0);
        const src = ch.engine.ctx.createBufferSource();
        const bodyGain = ch.engine.ctx.createGain();
        src.buffer = cached;
        bodyGain.gain.value = SAMPLE_SPECS[id]?.sampleGain ?? 0.32;
        src.connect(bodyGain).connect(bundle.gain);
        src.start(t);
        bundle.sources.push(src);
        bundle.nodes.push(src, bodyGain);
        bundle.endTime = t + (Number.isFinite(cached.duration) ? cached.duration : 2.5);
      } else if (proc) {
        hasRoom = (proc.room ?? 0) > 0;
        bundle = openBundle(ch, proc.room ?? 0);
        proc.render(ch, bundle, t, VOLUMES[id] ?? 0.06);
      } else {
        return false;
      }
      if (layer) installLayer(bundle, hasRoom);
      else installActiveOneShot(ch, bundle, hasRoom);
    } catch {
      return false;
    }

    lastPlayedAt[id] = nowMs;
    return true;
  },

  async prepareSound(id: SoundId): Promise<boolean> {
    const sample = SAMPLE_SPECS[id];
    const ch = sample ? ensureChannel() : null;
    return sample && ch ? warmupSound(ch.engine.ctx, id, sample.url, false) : false;
  },

  playToCompletion(id: SoundId): Promise<boolean> {
    if (typeof window === 'undefined' || isTabHidden()) return Promise.resolve(false);
    const ch = ensureChannel();
    const sample = SAMPLE_SPECS[id];
    const buffer = bufferCache.get(id);
    if (!ch || !sample || !buffer || ch.engine.ctx.state === 'closed') return Promise.resolve(false);

    cancelCompletion();
    const source = ch.engine.ctx.createBufferSource();
    const gain = ch.engine.ctx.createGain();
    source.buffer = buffer;
    gain.gain.value = sample.sampleGain;
    source.connect(gain).connect(ch.master);
    holdAudioActive('completion');

    return new Promise<boolean>((resolve) => {
      const handle: CompletionHandle = { source, gain, resolve };
      activeCompletion = handle;
      source.onended = () => {
        if (activeCompletion !== handle) return;
        activeCompletion = null;
        source.disconnect();
        gain.disconnect();
        releaseAudioActive('completion');
        resolve(true);
      };
      try {
        source.start(ch.engine.ctx.currentTime);
      } catch {
        activeCompletion = null;
        source.disconnect();
        gain.disconnect();
        releaseAudioActive('completion');
        resolve(false);
      }
    });
  },

  cancelCompletion,

  startLoop(id: SoundId): boolean {
    if (typeof window === 'undefined') return false;
    if (loopRegistry.has(id)) return true;
    const ch = ensureChannel();
    const sample = SAMPLE_SPECS[id];
    const buffer = bufferCache.get(id);
    if (!ch || !sample || !buffer || ch.engine.ctx.state === 'closed') return false;

    const { ctx } = ch.engine;
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    src.buffer = buffer;
    src.loop = true;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(sample.sampleGain, ctx.currentTime + LOOP_FADE_IN_SEC);
    src.connect(gain).connect(ch.master);
    src.start(ctx.currentTime);

    holdAudioActive(`loop:${id}`);
    loopRegistry.set(id, { id, src, gain, stopping: false });
    return true;
  },

  stopLoop(id: SoundId): void {
    const h = loopRegistry.get(id);
    if (!h) return;
    loopRegistry.delete(id);
    stopLoopHandle(channel, h);
  },

  isLoopPlaying(id: SoundId): boolean {
    const h = loopRegistry.get(id);
    return !!h && !h.stopping;
  },

  setLoopMuted(id: SoundId, isLoopMuted: boolean): void {
    const h = loopRegistry.get(id);
    if (!h || h.stopping || !channel) return;
    const target = isLoopMuted ? 0 : (SAMPLE_SPECS[id]?.sampleGain ?? 0.28);
    const now = channel.engine.ctx.currentTime;
    holdParam(h.gain.gain, now);
    try { h.gain.gain.linearRampToValueAtTime(target, now + 0.12); } catch { /* ignore */ }
  },

  hasBuffer: (id: SoundId): boolean => bufferCache.has(id),

  onBufferReady(id: SoundId, cb: () => void): () => void {
    if (bufferCache.has(id)) {
      if (typeof window !== 'undefined') {
        const timer = window.setTimeout(cb, 0);
        return () => window.clearTimeout(timer);
      }
      cb();
      return () => {};
    }
    const list = bufferReadySubscribers.get(id) ?? [];
    list.push(cb);
    bufferReadySubscribers.set(id, list);
    return () => {
      const current = bufferReadySubscribers.get(id);
      if (!current) return;
      const idx = current.indexOf(cb);
      if (idx >= 0) current.splice(idx, 1);
      if (current.length === 0) bufferReadySubscribers.delete(id);
    };
  },

  setMuted(next: boolean): void { muted = next; rampMasterGain(currentMasterGain()); },

  setMasterVolume(next: number): void {
    masterVolume = Number.isFinite(next) ? Math.min(1, Math.max(0, next)) : 1;
    rampMasterGain(currentMasterGain());
  },

  isMuted: (): boolean => muted,

  warmupSuperuserSounds(): void {
    if (!canWarmNoncriticalAssets()) return;
    if (channel) warmupSuperuserWave(channel.engine.ctx);
    else superuserWavePending = true;
  },

  primeOnGesture(): void {
    if (typeof window === 'undefined' || muted) return;
    ensureChannel();
  },

  get __debug(): SoundManagerDiagnostics {
    return {
      buffered: Array.from(bufferCache.keys()),
      inflight: Array.from(warmupInflight),
      attempted: Array.from(warmupAttempted),
      initialized: channel !== null,
      superuserWaveScheduled,
    };
  },

  __reset(): void {
    for (const h of loopRegistry.values()) stopLoopHandle(channel, h);
    loopRegistry.clear();
    cancelCompletion();
    if (channel) preemptActive(channel);
    activeOneShot = null;
    try { channel?.master.disconnect(); channel?.wetMaster?.disconnect(); } catch { /* ignore */ }
    channel = null;
    masterVolume = 1;
    siteSfxVolume = 1;
    muted = false;
    volumeUnsubscribe?.();
    volumeUnsubscribe = null;
    bufferCache.clear();
    warmupAttempted.clear();
    warmupInflight.clear();
    warmupTasks.clear();
    bufferReadySubscribers.clear();
    superuserWaveScheduled = false;
    superuserWavePending = false;
    for (const key of Object.keys(lastPlayedAt)) delete lastPlayedAt[key as SoundId];
    resetAudioEngine();
  },
};

/** Explicit user/agent volume set. Clamps 0..1, persists, and unmutes when positive. */
export function commitUserMasterVolume(volume: number): number {
  const next = setMasterVolumeImperative(volume, { unmuteIfPositive: true });
  soundManager.setMasterVolume(next);
  if (next > 0) soundManager.setMuted(false);
  return next;
}

/** @internal Exposed for unit tests. */
export const __test = {
  midiToHz,
  DEBOUNCE_MS,
  VOLUMES,
  hasActiveOneShot: (): boolean => activeOneShot !== null,
  loopCount: (): number => loopRegistry.size,
  seedBuffer: (id: SoundId, buffer: AudioBuffer): void => {
    bufferCache.set(id, buffer);
    notifyBufferReady(id);
  },
};
