import {
  getDiscoActiveSync,
  getEffectiveAudioCategoryVolumeSync,
  subscribeAudioCategoryVolume,
  subscribeDiscoActive,
} from '@/hooks/useStickers';
import {
  type AudioEngine,
  ROOM_SECONDS,
  ensureAudioEngine,
  fadeOutParam,
  glideParam,
  holdAudioActive,
  releaseAudioActive,
  resetAudioEngine,
  scheduleIdleSuspend,
} from '@/lib/audioEngine';
import { VOICE_SOUND_TOKENS as T } from '@/lib/designTokens';

/**
 * Voice-call cues synthesized with Web Audio on the shared AudioEngine: a desk
 * phone ringing on connect, a click as it is picked up, a hang-up, a soft tick when the agent acts, and a
 * breathing room tone that ducks under speech and yields to disco.
 */

/** Tones stop this many time constants into their decay (about -78 dB), far below audibility. */
const TAIL_TAUS = 9;
const VOICE_BED_HOLD_KEY = 'voice-ambient';

interface Bed {
  level: GainNode;
  sources: AudioScheduledSourceNode[];
}

interface VoiceChannel {
  engine: AudioEngine;
  out: GainNode;
  wetOut: GainNode | null;
  noise: AudioBuffer | null;
  bed: Bed | null;
  chime: GainNode | null;
  unsubscribe: () => void;
}

interface Voice {
  osc: OscillatorNode;
  end: number;
}

let channel: VoiceChannel | null = null;
let ducked = false;
let duckTimer: ReturnType<typeof setTimeout> | null = null;
let lastActionAt = -Infinity;

function clampVolume(volume: number): number {
  return Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 0;
}

function ensureChannel(): VoiceChannel | null {
  const engine = ensureAudioEngine();
  if (!engine) return null;
  if (channel && channel.engine === engine) return channel;

  channel?.unsubscribe();
  const { ctx } = engine;
  const initialVolume = clampVolume(getEffectiveAudioCategoryVolumeSync('voiceAgent'));
  const out = ctx.createGain();
  out.gain.value = initialVolume;
  out.connect(engine.output);

  let wetOut: GainNode | null = null;
  if (engine.roomSend) {
    wetOut = ctx.createGain();
    wetOut.gain.value = initialVolume;
    wetOut.connect(engine.roomSend);
  }

  const offVolume = subscribeAudioCategoryVolume('voiceAgent', (volume) => {
    const next = clampVolume(volume);
    glideParam(out.gain, next, ctx.currentTime, T.volumeTau);
    if (wetOut) glideParam(wetOut.gain, next, ctx.currentTime, T.volumeTau);
  });
  const offDisco = subscribeDiscoActive(() => setBedLevel(T.ambient.fadeInTau));

  channel = {
    engine,
    out,
    wetOut,
    noise: null,
    bed: null,
    chime: null,
    unsubscribe: () => {
      offVolume();
      offDisco();
    },
  };
  return channel;
}

/** One sine voice: linear attack from silence, exponential decay, stopped once inaudible. */
function tone(
  ctx: BaseAudioContext,
  bus: AudioNode,
  hz: number,
  at: number,
  peak: number,
  attackSec: number,
  tau: number,
): Voice {
  const osc = ctx.createOscillator();
  osc.frequency.value = hz;
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, at);
  env.gain.linearRampToValueAtTime(peak, at + attackSec);
  env.gain.setTargetAtTime(0, at + attackSec, tau);
  osc.connect(env).connect(bus);
  const end = at + attackSec + tau * TAIL_TAUS;
  osc.start(at);
  osc.stop(end);
  return { osc, end };
}

/** Play voices on a fresh bus (dry plus shared studio room send) that disconnects after the last voice. */
function playCue(ch: VoiceChannel, voices: (bus: GainNode, at: number) => Voice[]): GainNode {
  const { ctx } = ch.engine;
  const bus = ctx.createGain();
  bus.connect(ch.out);
  if (ch.wetOut) bus.connect(ch.wetOut);
  const last = voices(bus, ctx.currentTime + T.leadSec).reduce((a, b) => (b.end > a.end ? b : a));
  last.osc.onended = () => bus.disconnect();
  scheduleIdleSuspend(last.end + ROOM_SECONDS);
  return bus;
}

type Chime = typeof T.chime.connect | typeof T.chime.pickup | typeof T.chime.hangup;

function playChime({ notes, ring, peak }: Chime): void {
  const ch = ensureChannel();
  if (!ch) return;
  const { ctx } = ch.engine;
  if (ch.chime) fadeOutParam(ch.chime.gain, ctx.currentTime, T.chime.stealSec);
  ch.chime = playCue(ch, (bus, at) => notes.flatMap(([hz, after]) => T.chime.partials.map(([ratio, gain, tau]) => (
    tone(ctx, bus, hz * ratio, at + after, peak * gain, T.chime.attackSec, tau * ring)
  ))));
}

function bedTarget(): number {
  return getDiscoActiveSync() ? 0 : T.ambient.level * (ducked ? T.ambient.duckRatio : 1);
}

function setBedLevel(tau: number): void {
  if (channel?.bed) {
    glideParam(channel.bed.level.gain, bedTarget(), channel.engine.ctx.currentTime, tau);
  }
}

/** Band-limited noise that breathes slowly: a seamless, barely-there room tone. */
function startBed(ch: VoiceChannel): Bed {
  const { ctx } = ch.engine;
  if (!ch.noise) {
    ch.noise = ctx.createBuffer(1, Math.round(ctx.sampleRate * T.ambient.loopSec), ctx.sampleRate);
    const data = ch.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const highpass = ctx.createBiquadFilter();
  highpass.type = 'highpass';
  highpass.frequency.value = T.ambient.highpassHz;
  const lowpass = ctx.createBiquadFilter();
  lowpass.type = 'lowpass';
  lowpass.frequency.value = T.ambient.lowpassHz;
  const breath = ctx.createGain();
  const lfo = ctx.createOscillator();
  lfo.frequency.value = T.ambient.breathHz;
  const depth = ctx.createGain();
  depth.gain.value = T.ambient.breathDepth;
  lfo.connect(depth).connect(breath.gain);
  const level = ctx.createGain();
  level.gain.value = 0;
  highpass.connect(lowpass).connect(breath).connect(level).connect(ch.out);
  const sources: AudioScheduledSourceNode[] = [lfo];
  for (const rate of [1, T.ambient.driftRate]) {
    const noise = ctx.createBufferSource();
    noise.buffer = ch.noise;
    noise.loop = true;
    noise.playbackRate.value = rate;
    noise.connect(highpass);
    sources.push(noise);
  }
  for (const source of sources) source.start();
  return { level, sources };
}

/** The phone rings. Call it from the user's click: it also creates and unlocks the shared audio context. */
export function playVoiceConnect(): void {
  playChime(T.chime.connect);
}

/** The other end picks up. */
export function playVoicePickup(): void {
  playChime(T.chime.pickup);
}

export function playVoiceHangup(): void {
  playChime(T.chime.hangup);
}

export function playVoiceAction(): void {
  const now = performance.now();
  if (now - lastActionAt < T.action.minIntervalMs) return;
  const ch = ensureChannel();
  if (!ch) return;
  lastActionAt = now;
  const { ctx } = ch.engine;
  playCue(ch, (bus, at) => {
    const voice = tone(ctx, bus, T.action.fromHz, at, T.action.peak, T.action.attackSec, T.action.tau);
    voice.osc.frequency.setValueAtTime(T.action.fromHz, at);
    voice.osc.frequency.exponentialRampToValueAtTime(T.action.toHz, at + T.action.glideSec);
    return [voice];
  });
}

/** Fade the room tone in for a call; a no-op while it is already playing. */
export function startVoiceAmbient(): void {
  const ch = ensureChannel();
  if (!ch || ch.bed) return;
  holdAudioActive(VOICE_BED_HOLD_KEY);
  ch.bed = startBed(ch);
  glideParam(ch.bed.level.gain, bedTarget(), ch.engine.ctx.currentTime + T.ambient.delaySec, T.ambient.fadeInTau);
}

export function duckVoiceAmbient(shouldDuck: boolean): void {
  if (shouldDuck) {
    if (duckTimer) clearTimeout(duckTimer);
    duckTimer = null;
    if (ducked) return;
    ducked = true;
    setBedLevel(T.ambient.duckAttackTau);
    return;
  }
  if (!ducked || duckTimer) return;
  duckTimer = setTimeout(() => {
    duckTimer = null;
    ducked = false;
    setBedLevel(T.ambient.duckReleaseTau);
  }, T.ambient.duckHoldMs);
}

/** Fade the room tone to silence and stop it; chimes that are already playing ring out. */
export function stopVoiceSounds(): void {
  ducked = false;
  if (duckTimer) clearTimeout(duckTimer);
  duckTimer = null;
  lastActionAt = -Infinity;
  const ch = channel;
  const bed = ch?.bed;
  if (!ch || !bed) return;
  ch.bed = null;
  const now = ch.engine.ctx.currentTime;
  fadeOutParam(bed.level.gain, now, T.ambient.fadeOutSec);
  for (const source of bed.sources) {
    source.onended = () => bed.level.disconnect();
    source.stop(now + T.ambient.fadeOutSec + T.leadSec);
  }
  releaseAudioActive(VOICE_BED_HOLD_KEY, now + T.ambient.fadeOutSec);
}

export function resetVoiceSoundsForTests(): void {
  stopVoiceSounds();
  channel?.unsubscribe();
  channel = null;
  resetAudioEngine();
}
