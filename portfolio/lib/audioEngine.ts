/**
 * Shared lazy Web Audio engine for site SFX and voice-call cues.
 *
 * Maintains one AudioContext, one protective output limiter, one subtle
 * darkened studio room convolver, one reusable noise buffer, and automatic
 * idle suspension after scheduled cue tails finish.
 */

export const IDLE_SUSPEND_MS = 1500;
export const ROOM_SECONDS = 0.85;
export const ROOM_SEND_GAIN = 0.22;

const ROOM_DECAY_TAU = 0.21;
const ROOM_DAMPING = 0.32;
/** Long enough for the longest burst; it is made inside the first tap, so shorter is snappier. */
const NOISE_SECONDS = 0.5;
/** The room is built once the animation the first tap started has finished. */
const ROOM_WARMUP_DELAY_MS = 1200;
const TAIL_TAUS = 9;

type WebkitWindow = Window & typeof globalThis & { webkitAudioContext?: typeof AudioContext };

export interface AudioEngine {
  readonly ctx: AudioContext;
  readonly output: AudioNode;
  readonly roomSend: GainNode | null;
  readonly noise: AudioBuffer;
}

export interface ToneOptions {
  freq: number;
  freqEnd?: number;
  type?: OscillatorType;
  at: number;
  peak: number;
  attackSec?: number;
  tau?: number;
  duration?: number;
  detune?: number;
}

export interface FilteredNoiseOptions {
  filterType?: BiquadFilterType;
  freqStart: number;
  freqMid?: number;
  freqEnd: number;
  q?: number;
  at: number;
  duration: number;
  peak: number;
  attackSec?: number;
}

let engine: AudioEngine | null = null;
let quietAt = 0;
let suspendTimer: ReturnType<typeof setTimeout> | null = null;
let suspendInFlight = false;
let warmupCancel: (() => void) | null = null;
const activeHolders = new Set<string>();

/** Perceptual quadratic volume curve: 0 is silent, 0.5 feels half as loud, 1 is full level. */
export function perceptualGain(linear01: number): number {
  if (!Number.isFinite(linear01)) return 0;
  const clamped = Math.min(1, Math.max(0, linear01));
  return clamped * clamped;
}

/** Subtle micro-variation (+/- pct, default 2.5%) so repeated clicks feel organic. */
export function humanize(value: number, pct = 0.025): number {
  return value * (1 + (Math.random() * 2 - 1) * pct);
}

/** Anchor an AudioParam at its current value before scheduling a new ramp. */
export function holdParam(param: AudioParam, at: number): void {
  try {
    param.cancelScheduledValues(at);
    param.setValueAtTime(param.value, at);
  } catch { /* ignore */ }
}

/** Exponentially glide an AudioParam to target with time constant tau. */
export function glideParam(param: AudioParam, target: number, at: number, tau: number): void {
  holdParam(param, at);
  try {
    if (typeof param.setTargetAtTime === 'function') param.setTargetAtTime(target, at, tau);
    else param.linearRampToValueAtTime(target, at + tau * 3);
  } catch { /* ignore */ }
}

/** Smoothly ramp an AudioParam down to floor (default 0) over seconds. */
export function fadeOutParam(param: AudioParam, at: number, seconds: number, floor = 0): void {
  holdParam(param, at);
  try {
    param.linearRampToValueAtTime(floor, at + seconds);
  } catch { /* ignore */ }
}

/** Create a pitched oscillator voice with clean zero-start envelope and automatic stop. */
export function createTone(ctx: AudioContext, dest: AudioNode, opts: ToneOptions): { osc: OscillatorNode; gain: GainNode; end: number } {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const attack = opts.attackSec ?? 0.008;

  osc.type = opts.type ?? 'sine';
  osc.frequency.setValueAtTime(Math.max(opts.freq, 20), opts.at);
  if (opts.detune && osc.detune) osc.detune.value = opts.detune;

  gain.gain.setValueAtTime(0, opts.at);
  gain.gain.linearRampToValueAtTime(opts.peak, opts.at + attack);

  let end: number;
  if (opts.tau !== undefined) {
    end = opts.at + attack + opts.tau * TAIL_TAUS;
    if (typeof gain.gain.setTargetAtTime === 'function') gain.gain.setTargetAtTime(0, opts.at + attack, opts.tau);
    else gain.gain.linearRampToValueAtTime(0, end);
  } else {
    const duration = Math.max(opts.duration ?? 0.1, attack + 0.005);
    end = opts.at + duration + 0.02;
    gain.gain.linearRampToValueAtTime(0, opts.at + duration);
  }

  if (opts.freqEnd !== undefined && opts.freqEnd !== opts.freq) {
    const glideEnd = opts.duration !== undefined ? opts.at + opts.duration : end;
    osc.frequency.exponentialRampToValueAtTime(Math.max(opts.freqEnd, 20), glideEnd);
  }

  osc.connect(gain).connect(dest);
  osc.start(opts.at);
  osc.stop(end);
  return { osc, gain, end };
}

/** Create a filtered noise burst using the shared pink-ish noise buffer. */
export function createFilteredNoise(
  ctx: AudioContext,
  noise: AudioBuffer,
  dest: AudioNode,
  opts: FilteredNoiseOptions,
): { src: AudioBufferSourceNode; filter: BiquadFilterNode; gain: GainNode; end: number } {
  const src = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  const attack = opts.attackSec ?? 0.008;

  src.buffer = noise;
  src.loop = opts.duration > NOISE_SECONDS * 0.9;
  filter.type = opts.filterType ?? 'bandpass';
  filter.Q.value = opts.q ?? 1.4;
  filter.frequency.setValueAtTime(Math.max(opts.freqStart, 30), opts.at);
  if (opts.freqMid !== undefined) {
    filter.frequency.exponentialRampToValueAtTime(Math.max(opts.freqMid, 30), opts.at + opts.duration * 0.45);
  }
  filter.frequency.exponentialRampToValueAtTime(Math.max(opts.freqEnd, 30), opts.at + opts.duration);

  gain.gain.setValueAtTime(0, opts.at);
  gain.gain.linearRampToValueAtTime(opts.peak, opts.at + attack);
  gain.gain.linearRampToValueAtTime(0, opts.at + opts.duration);

  const end = opts.at + opts.duration + 0.03;
  src.connect(filter).connect(gain).connect(dest);
  src.start(opts.at);
  src.stop(end);
  return { src, filter, gain, end };
}

function buildNoiseBuffer(ctx: AudioContext): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * NOISE_SECONDS));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < length; i++) {
    const w = Math.random() * 2 - 1;
    b0 = 0.997 * b0 + w * 0.029;
    b1 = 0.985 * b1 + w * 0.032;
    b2 = 0.950 * b2 + w * 0.048;
    data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + w * 0.35) * 0.85));
  }
  return buffer;
}

function buildRoomImpulse(ctx: AudioContext): AudioBuffer {
  const length = Math.max(1, Math.round(ctx.sampleRate * ROOM_SECONDS));
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);
  const fadeIn = Math.max(1, Math.round(ctx.sampleRate * 0.003));
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let dark = 0;
    for (let i = 0; i < length; i++) {
      dark += (Math.random() * 2 - 1 - dark) * ROOM_DAMPING;
      const head = i < fadeIn ? i / fadeIn : 1;
      const tail = Math.min(1, (length - i) / (length * 0.12));
      data[i] = dark * head * tail * Math.exp(-i / (ctx.sampleRate * ROOM_DECAY_TAU));
    }
  }
  return impulse;
}

function scheduleWarmup(task: () => void): () => void {
  let idle = 0;
  const timer = setTimeout(() => {
    if (typeof window.requestIdleCallback === 'function') idle = window.requestIdleCallback(task, { timeout: 1500 });
    else task();
  }, ROOM_WARMUP_DELAY_MS);
  return () => {
    clearTimeout(timer);
    if (idle) window.cancelIdleCallback?.(idle);
  };
}

function createEngine(): AudioEngine | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as WebkitWindow).webkitAudioContext;
  if (!Ctor) return null;
  let ctx: AudioContext;
  try { ctx = new Ctor(); } catch { return null; }

  let output: AudioNode = ctx.destination;
  if (typeof ctx.createDynamicsCompressor === 'function') {
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -14;
    limiter.knee.value = 18;
    limiter.ratio.value = 6;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.08;
    limiter.connect(ctx.destination);
    output = limiter;
  }

  let roomSend: GainNode | null = null;
  let noiseBuffer: AudioBuffer | null = null;

  // iOS Safari unlock: synchronous resume + 1-sample silent buffer on first gesture.
  try {
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') void ctx.resume().catch(() => {});
    const src = ctx.createBufferSource();
    src.buffer = ctx.createBuffer(1, 1, 22050);
    src.connect(ctx.destination);
    src.start(0);
    src.stop(ctx.currentTime + 0.001);
  } catch { /* non-fatal */ }

  const created: AudioEngine = {
    ctx,
    output,
    get roomSend() {
      return roomSend;
    },
    get noise() {
      if (!noiseBuffer) noiseBuffer = buildNoiseBuffer(ctx);
      return noiseBuffer;
    },
  };

  warmupCancel?.();
  warmupCancel = scheduleWarmup(() => {
    warmupCancel = null;
    if (engine !== created) return;
    if (!noiseBuffer) noiseBuffer = buildNoiseBuffer(ctx);
    if (!roomSend && typeof ctx.createConvolver === 'function') {
      const send = ctx.createGain();
      send.gain.value = ROOM_SEND_GAIN;
      const room = ctx.createConvolver();
      room.buffer = buildRoomImpulse(ctx);
      send.connect(room).connect(output);
      roomSend = send;
    }
  });

  return created;
}

export function getAudioEngine(): AudioEngine | null { return engine; }

export function cancelIdleSuspend(): void {
  if (suspendTimer !== null) { clearTimeout(suspendTimer); suspendTimer = null; }
}

/** Lazily initialize (or wake) the shared AudioEngine. Cancels pending idle suspension. */
export function ensureAudioEngine(): AudioEngine | null {
  if (!engine) {
    engine = createEngine();
    quietAt = 0;
    return engine;
  }
  cancelIdleSuspend();
  if ((engine.ctx.state === 'suspended' || suspendInFlight) && typeof engine.ctx.resume === 'function') {
    suspendInFlight = false;
    void engine.ctx.resume().catch(() => {});
  }
  return engine;
}

/** Schedule automatic AudioContext.suspend() 1500ms after quietUntilSec when idle. */
export function scheduleIdleSuspend(quietUntilSec: number): void {
  const current = engine;
  if (!current) return;
  quietAt = Math.max(quietAt, quietUntilSec);
  if (activeHolders.size > 0) return;
  cancelIdleSuspend();
  const waitMs = Math.max(0, quietAt - current.ctx.currentTime) * 1000 + IDLE_SUSPEND_MS;
  suspendTimer = setTimeout(() => {
    suspendTimer = null;
    if (engine !== current || activeHolders.size > 0 || typeof current.ctx.suspend !== 'function') return;
    suspendInFlight = true;
    void current.ctx.suspend().catch(() => {}).finally(() => { suspendInFlight = false; });
  }, waitMs);
}

/** Keep the shared AudioContext awake while a loop, completion cue, or ambient bed is active. */
export function holdAudioActive(key: string): void {
  activeHolders.add(key);
  cancelIdleSuspend();
}

/** Release an active audio hold and schedule idle suspension once no holds remain. */
export function releaseAudioActive(key: string, quietUntilSec?: number): void {
  activeHolders.delete(key);
  if (engine && activeHolders.size === 0) scheduleIdleSuspend(quietUntilSec ?? engine.ctx.currentTime);
}

/** Tear down the shared AudioContext and timers. Test-only. */
export function resetAudioEngine(): void {
  warmupCancel?.();
  warmupCancel = null;
  cancelIdleSuspend();
  activeHolders.clear();
  quietAt = 0;
  suspendInFlight = false;
  const current = engine;
  engine = null;
  if (current) {
    try { if (typeof current.ctx.close === 'function') void current.ctx.close(); } catch { /* ignore */ }
  }
}
