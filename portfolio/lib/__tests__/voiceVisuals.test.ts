import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VOICE_DOODLE_TOKENS } from '@/lib/designTokens';
import type { VoiceAgentPhase } from '@/lib/voiceAgentProtocol';
import VoiceDoodle from '@/components/voice/VoiceDoodle';
import VoiceStage from '@/components/voice/VoiceStage';

const state = vi.hoisted(() => ({
  reduced: false,
  level: 0,
  listeners: new Set<(value: number) => void>(),
  hangup: vi.fn(),
  retry: vi.fn(),
  enableMic: vi.fn(),
  snapshot: {
    hud: 'intro', introComplete: false, phase: 'listening' as VoiceAgentPhase,
    lowNetwork: false, agentLine: '', userLine: '', recovery: 'none',
    exitLine: 'Catch you later.', status: 'Listening', welcomeHint: 'Ask about my work.',
    micLive: true, error: null as string | null, subtitlePhase: 'visible',
  },
}));
vi.mock('@/lib/voiceAudio', () => ({
  getVoicePlaybackLevel: () => state.level,
  subscribeVoicePlaybackLevel: (listener: (value: number) => void) => {
    state.listeners.add(listener);
    return () => state.listeners.delete(listener);
  },
}));
vi.mock('@/hooks/useEffectiveReducedMotion', () => ({ useEffectiveReducedMotion: () => state.reduced }));
vi.mock('@/lib/voiceSessionRuntime', () => ({
  subscribeVoiceSession: () => () => {},
  getVoiceSessionSnapshot: () => state.snapshot,
  getServerVoiceSessionSnapshot: () => state.snapshot,
  requestVoiceHangup: state.hangup,
  retryVoiceSession: state.retry,
  enableVoiceCapture: state.enableMic,
  VOICE_EXIT_VEIL_MS: 1400,
  VOICE_SUBTITLE_FADE_MS: 280,
}));

class ElementMock {
  constructor(readonly insideStage = true) {}
  focus = vi.fn();
  style: Record<string, unknown> & { transform: string; opacity: string } = Object.assign(Object.create({
    setProperty(this: Record<string, unknown>, name: string, value: string) { this[name] = value; },
    removeProperty(this: Record<string, unknown>, name: string) { delete this[name]; },
  }), { transform: '', opacity: '' });
  dataset: Record<string, string> = {};
  animations = [{ updatePlaybackRate: vi.fn() }];
  getAnimations = () => this.animations;
  getBoundingClientRect = () => ({ x: 100, y: 100, width: 64, height: 64 });
  animate = vi.fn(() => ({ cancel: vi.fn() }));
  contains = (node: unknown) => node instanceof ElementMock && node.insideStage;
}

let tree: TestRenderer.ReactTestRenderer;
let mocks: Array<{ props: Record<string, unknown>; node: ElementMock }>;
let frames: Map<number, FrameRequestCallback>;
let frameId: number;
let keys: Map<string, (event: KeyboardEvent) => void>;
let priorFocus: ElementMock;
let now: number;
let doc: { activeElement: unknown };

const mount = (element: React.ReactElement) => act(() => {
  tree = TestRenderer.create(element, { createNodeMock: ({ props }) => {
    const node = new ElementMock();
    mocks.push({ props: props as Record<string, unknown>, node });
    return node;
  } });
});
const update = (element: React.ReactElement) => act(() => tree.update(element));
/** Elements handed to refs, in the order they were attached. */
const refs = (match: (props: Record<string, unknown>) => boolean) => mocks.filter(({ props }) => match(props)).map(({ node }) => node);
const refByClass = (name: string) => refs(props => String(props.className).split(' ').includes(name)).at(-1)!;
const mouthOpening = () => Number(/^scaleY\((.+)\)$/.exec(refByClass('doodle-talk').style.transform)?.[1] ?? 0);
const hangupRefs = () => refs(props => props['aria-label'] === 'Hang up voice call');
const runFrame = () => {
  now += 16;
  const [id, callback] = [...frames][0]!;
  frames.delete(id);
  act(() => callback(now));
};
const pressEscape = () => {
  const preventDefault = vi.fn();
  keys.get('keydown')?.({ key: 'Escape', defaultPrevented: false, preventDefault } as unknown as KeyboardEvent);
  return preventDefault;
};
const portrait = (phase: VoiceAgentPhase, reducedMotion = false) => React.createElement(VoiceDoodle, { phase, reducedMotion });
const stage = () => React.createElement(VoiceStage);
const live = { hud: 'live', introComplete: true } as const;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  mocks = [];
  frames = new Map();
  frameId = 0;
  now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.set(++frameId, callback); return frameId; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id); });
  keys = new Map();
  priorFocus = new ElementMock(false);
  doc = { activeElement: priorFocus };
  vi.stubGlobal('HTMLElement', ElementMock);
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', {
    addEventListener: (key: string, callback: (event: KeyboardEvent) => void) => keys.set(key, callback),
    removeEventListener: (key: string) => keys.delete(key),
  });
  state.reduced = false;
  state.level = 0;
  state.snapshot = { ...state.snapshot, hud: 'intro', introComplete: false, phase: 'listening', recovery: 'none', error: null, micLive: true, agentLine: '' };
  vi.clearAllMocks();
});
afterEach(() => {
  act(() => tree?.unmount());
  expect(frames.size).toBe(0);
  expect(state.listeners.size).toBe(0);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('VoiceDoodle', () => {
  it.each(['idle', 'connecting', 'listening', 'thinking', 'speaking', 'acting', 'exiting', 'error'] as VoiceAgentPhase[])(
    'does no per-frame work while the agent is silent (%s)',
    phase => {
      mount(portrait(phase));
      expect(frames.size).toBe(0);
      expect(refByClass('doodle-talk').style.transform).toBe('');
    },
  );

  it('opens the mouth with the voice, survives a phase change, and closes it again', () => {
    state.level = 1;
    mount(portrait('speaking'));
    runFrame();
    const first = mouthOpening();
    expect(first).toBeGreaterThan(VOICE_DOODLE_TOKENS.mouthRest);
    expect(refByClass('doodle-mouths').style.opacity).toBe('0');
    for (let i = 0; i < 30; i++) runFrame();
    expect(mouthOpening()).toBe(1);

    update(portrait('listening'));
    expect(mouthOpening()).toBe(1);
    expect(frames.size).toBe(1);

    state.listeners.forEach(listener => listener(0));
    for (let i = 0; i < 200 && frames.size; i++) runFrame();
    expect(frames.size).toBe(0);
    expect(refByClass('doodle-talk').style).toMatchObject({ transform: '', opacity: '' });
    expect(refByClass('doodle-mouths').style.opacity).toBe('');

    state.listeners.forEach(listener => listener(0.5));
    expect(frames.size).toBe(1);
    runFrame();
  });

  it('stays still under reduced motion, including when it is enabled mid-speech', () => {
    state.level = 1;
    mount(portrait('speaking'));
    runFrame();
    update(portrait('speaking', true));
    expect(frames.size).toBe(0);
    expect(state.listeners.size).toBe(0);
    expect(refByClass('doodle-talk').style.transform).toBe('');
  });
});

describe('VoiceDoodle between lines', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
  afterEach(() => { vi.useRealTimers(); });

  /** Plays `seconds` of a call and returns everything he did. */
  const watch = (seconds: number) => {
    const figure = refByClass('voice-doodle');
    const seen = new Set<string>();
    for (let i = 0; i < seconds * 20; i++) {
      now += 50;
      vi.advanceTimersByTime(50);
      if ('blink' in figure.dataset) seen.add('blink');
      if (figure.dataset.bit) seen.add(figure.dataset.bit);
    }
    return seen;
  };

  it('blinks, looks around and keeps himself busy while he listens, without per-frame work', () => {
    mount(portrait('listening'));
    const early = watch(5);
    expect(early).toContain('blink');
    expect(early).not.toContain('sip');
    expect([...watch(240)]).toEqual(expect.arrayContaining(['blink', 'look', 'brow', 'nod', 'sip', 'hum']));
    expect(frames.size).toBe(0);
  });

  it('looks toward the pointer once it has moved', () => {
    mount(portrait('listening'));
    expect(watch(120)).not.toContain('page');
    keys.get('pointermove')?.({ clientX: -900, clientY: 130 } as unknown as KeyboardEvent);
    const figure = refByClass('voice-doodle');
    for (let i = 0; i < 6000 && figure.dataset.bit !== 'page'; i++) vi.advanceTimersByTime(50);
    expect(Number(figure.style['--look-x'])).toBeCloseTo(-1, 1);
  });

  it('drops what he was doing when the phase changes', () => {
    mount(portrait('listening'));
    const figure = refByClass('voice-doodle');
    for (let i = 0; i < 400 && figure.dataset.bit !== 'look'; i++) vi.advanceTimersByTime(50);
    update(portrait('acting'));
    expect(figure.dataset).toEqual({});
    expect(figure.style).not.toHaveProperty('--look-x');
    expect([...watch(60)]).toEqual(['blink']);
  });

  it('holds still under reduced motion', () => {
    mount(portrait('listening', true));
    expect(watch(60).size).toBe(0);
  });
});

describe('VoiceStage', () => {
  it('opens as a modal intro with focus and Escape wired up', () => {
    mount(stage());
    const root = tree.root.find(node => node.props['data-voice-stage'] === true);
    expect(root.props.role).toBe('dialog');
    expect(tree.root.findByType(VoiceDoodle).props.size).toBeUndefined();
    const [chromeHangup] = hangupRefs();
    expect(chromeHangup!.focus).toHaveBeenCalled();
    expect(pressEscape()).toHaveBeenCalled();
    expect(state.hangup).toHaveBeenCalledOnce();
    act(() => tree.unmount());
    expect(priorFocus.focus).toHaveBeenCalled();
    expect(keys.size).toBe(0);
  });

  it.each([false, true])('hands the intro over to the dock (reduced motion: %s)', reduced => {
    state.reduced = reduced;
    mount(stage());
    state.snapshot = { ...state.snapshot, ...live };
    update(stage());
    const portraits = tree.root.findAllByType(VoiceDoodle);
    expect(portraits.map(node => node.props.size)).toEqual(['dock']);
    expect(refByClass('voice-dock-portrait').animate).toHaveBeenCalledTimes(reduced ? 0 : 1);
    const chrome = tree.root.find(node => typeof node.props.className === 'string' && node.props.className.startsWith('voice-stage-chrome'));
    expect(chrome.props.inert).toBe(true);
    expect(priorFocus.focus).toHaveBeenCalled();
  });

  it('leaves Escape to the page during a live call unless focus is in the dock', () => {
    state.snapshot = { ...state.snapshot, ...live, agentLine: 'Hello.' };
    mount(stage());
    expect(tree.root.find(node => node.props['data-voice-stage'] === true).props.role).toBe('complementary');
    expect(pressEscape()).not.toHaveBeenCalled();
    expect(state.hangup).not.toHaveBeenCalled();
    doc.activeElement = new ElementMock(true);
    expect(pressEscape()).toHaveBeenCalled();
    expect(state.hangup).toHaveBeenCalledOnce();
  });

  it.each([false, true])('keeps an exit in the presentation it started from (introComplete: %s)', introComplete => {
    state.snapshot = { ...state.snapshot, ...(introComplete ? live : {}) };
    mount(stage());
    state.snapshot = { ...state.snapshot, hud: 'exiting', phase: 'exiting' };
    update(stage());
    const root = tree.root.find(node => node.props['data-voice-stage'] === true);
    expect(root.props.role).toBe(introComplete ? 'complementary' : 'dialog');
    expect(tree.root.findByType(VoiceDoodle).props.size).toBe(introComplete ? 'dock' : undefined);
    const farewells = tree.root.findAll(node => node.type === 'p' && node.children.includes('Catch you later.'));
    expect(farewells.some(node => node.parent?.parent?.props.className?.includes('voice-dock-transcript') ?? false)).toBe(introComplete);
  });

  it('keeps retry and enable-mic controls usable', () => {
    state.snapshot = { ...state.snapshot, recovery: 'retryable' };
    mount(stage());
    act(() => tree.root.findAllByType('button').find(button => button.children.includes('Try again'))!.props.onClick());
    expect(state.retry).toHaveBeenCalledOnce();
    state.snapshot = { ...state.snapshot, recovery: 'none', micLive: false, error: 'Microphone blocked' };
    update(stage());
    act(() => tree.root.findAllByType('button').find(button => button.children.includes('Enable mic'))!.props.onClick());
    expect(state.enableMic).toHaveBeenCalledOnce();
  });
});
