import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VoiceAgentPhase } from '@/lib/voiceAgentProtocol';
import { createDoodleRig, type DoodleRig } from '@/components/voice/doodleRig';
import VoiceDoodle from '@/components/voice/VoiceDoodle';
import VoiceStage from '@/components/voice/VoiceStage';

const state = vi.hoisted(() => ({
  reduced: false,
  mouth: null as { open: number; wide: number; teeth: number } | null,
  listeners: new Set<() => void>(),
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
  readVoiceMouth: () => state.mouth,
  subscribeVoiceMouth: (listener: () => void) => {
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
  style: Record<string, string> = {};
  dataset: Record<string, string> = {};
  attributes: Record<string, string> = {};
  parts = new Map<string, ElementMock>();
  setAttribute = (name: string, value: string) => { this.attributes[name] = value; };
  getAttribute = (name: string) => this.attributes[name] ?? null;
  querySelector = (selector: string) => {
    const name = /data-part="(.+)"/.exec(selector)![1]!;
    if (!this.parts.has(name)) this.parts.set(name, new ElementMock());
    return this.parts.get(name)!;
  };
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
let rig: DoodleRig;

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
const figure = () => refByClass('voice-doodle');
const part = (name: string) => figure().querySelector(`[data-part="${name}"]`);
const numbers = (text = '') => (text.match(/-?[\d.]+/g) ?? []).map(Number);
/** How far his mouth is open: the drop from its upper to its lower edge. */
const mouthOpening = () => { const d = numbers(part('mouth').attributes.d); return d[11]! - d[3]!; };
const eyeOpening = () => { const d = numbers(part('whiteL').attributes.d); return d[7]! - d[3]!; };
const hangupRefs = () => refs(props => props['aria-label'] === 'Hang up voice call');
const runFrame = () => {
  now += 16;
  const [id, callback] = [...frames][0] ?? [];
  if (!id || !callback) return;
  frames.delete(id);
  act(() => callback(now));
};
const pressEscape = () => {
  const preventDefault = vi.fn();
  keys.get('keydown')?.({ key: 'Escape', defaultPrevented: false, preventDefault } as unknown as KeyboardEvent);
  return preventDefault;
};
const runFrames = (count: number) => { for (let i = 0; i < count; i++) runFrame(); };
const portrait = (phase: VoiceAgentPhase, reducedMotion = false) => React.createElement(VoiceDoodle, { phase, reducedMotion, rig });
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
  state.mouth = null;
  rig = createDoodleRig();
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
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    vi.spyOn(Math, 'random').mockReturnValue(0.5);
  });
  afterEach(() => { vi.useRealTimers(); });

  it('comes to rest and stops the loop when nothing is happening', () => {
    mount(portrait('listening'));
    runFrames(5);
    expect(frames.size).toBe(0);
    expect(mouthOpening()).toBe(0);
  });

  it('opens his mouth with the voice, closes it after, and then stops the loop', () => {
    mount(portrait('listening'));
    runFrames(5);
    state.mouth = { open: 1, wide: 0.5, teeth: 0 };
    state.listeners.forEach(listener => listener());
    runFrames(60);
    expect(mouthOpening()).toBeGreaterThan(8);
    update(portrait('listening'));
    expect(mouthOpening()).toBeGreaterThan(8);

    state.mouth = null;
    runFrames(300);
    expect(mouthOpening()).toBe(0);
    expect(frames.size).toBe(0);
  });

  it('never jumps between poses, even when the call changes phase mid-movement', () => {
    mount(portrait('connecting'));
    const phases: VoiceAgentPhase[] = ['speaking', 'thinking', 'acting', 'listening', 'error', 'exiting'];
    const moving = ['phone', 'hand'] as const;
    let before = moving.map(name => numbers(part(name).style.transform));
    for (const phase of phases) {
      update(portrait(phase));
      for (let i = 0; i < 25; i++) {
        runFrame();
        const after = moving.map(name => numbers(part(name).style.transform));
        after.forEach((values, k) => {
          expect(Math.hypot(values[0]! - before[k]![0]!, values[1]! - before[k]![1]!)).toBeLessThan(6);
        });
        before = after;
      }
    }
  });

  it('picks up and puts down what he holds only while his hand is out of the picture', () => {
    mount(portrait('thinking'));
    runFrames(120);
    const holding = () => part('pencil').attributes.visibility === 'inherit';
    const height = () => numbers(part('hand').style.transform)[1]!;
    expect(height()).toBeLessThan(100);
    expect(holding()).toBe(false);
    for (const phase of ['acting', 'listening'] as VoiceAgentPhase[]) {
      const was = holding();
      update(portrait(phase));
      let lowest = 0;
      for (let i = 0; i < 200 && holding() === was; i++) { runFrame(); lowest = Math.max(lowest, height()); }
      if (phase === 'acting') expect(holding()).toBe(true);
      expect(lowest).toBeGreaterThan(110);
      runFrames(120);
    }
  });

  it('carries on from the same pose when the dock takes over', () => {
    mount(portrait('thinking'));
    runFrames(20);
    const mid = part('hand').style.transform;
    act(() => tree.unmount());
    mount(portrait('thinking'));
    expect(part('hand').style.transform).toBe(mid);
  });

  it('takes each pose at once and holds it under reduced motion, including when it is enabled mid-speech', () => {
    state.mouth = { open: 1, wide: 0.5, teeth: 0 };
    mount(portrait('speaking'));
    runFrames(10);
    update(portrait('speaking', true));
    expect(frames.size).toBe(0);
    expect(state.listeners.size).toBe(0);
    expect(mouthOpening()).toBe(0);
    update(portrait('thinking', true));
    expect(numbers(part('hand').style.transform)[1]).toBeLessThan(100);
    expect(frames.size).toBe(0);
  });
});

describe('VoiceDoodle between lines', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); });
  afterEach(() => { vi.useRealTimers(); });

  /** Plays `seconds` of a call and returns everything he did. */
  const watch = (seconds: number) => {
    const seen = new Set<string>();
    for (let i = 0; i < seconds * 60; i++) {
      runFrame();
      if (!frames.size) now += 16;
      vi.advanceTimersByTime(16);
      if (eyeOpening() < 1) seen.add('blink');
      if (figure().dataset.bit) seen.add(figure().dataset.bit!);
    }
    return seen;
  };

  it('blinks, looks around and keeps himself busy while he listens', () => {
    mount(portrait('listening'));
    const early = watch(5.5);
    expect(early).toContain('blink');
    expect(early).not.toContain('sip');
    expect([...watch(240)]).toEqual(expect.arrayContaining(['blink', 'look', 'brow', 'nod', 'sip', 'hum']));
  });

  it('waves hello once, then talks with his hands', () => {
    mount(portrait('speaking'));
    expect(watch(1)).toContain('hello');
    update(portrait('listening'));
    update(portrait('speaking'));
    const later = watch(60);
    expect(later).not.toContain('hello');
    expect([...later]).toEqual(expect.arrayContaining(['explain', 'point', 'chest']));
  });

  it('looks toward the pointer once it has moved', () => {
    mount(portrait('listening'));
    expect(watch(60)).not.toContain('page');
    keys.get('pointermove')?.({ clientX: -900, clientY: 130 } as unknown as KeyboardEvent);
    for (let i = 0; i < 9000 && figure().dataset.bit !== 'page'; i++) { runFrame(); vi.advanceTimersByTime(16); }
    for (let i = 0; i < 40; i++) { runFrame(); vi.advanceTimersByTime(16); }
    expect(numbers(part('irisL').style.transform)[0]).toBeLessThan(-2);
  });

  it('drops what he was doing when the phase changes', () => {
    mount(portrait('listening'));
    for (let i = 0; i < 9000 && !figure().dataset.bit; i++) vi.advanceTimersByTime(16);
    update(portrait('acting'));
    expect(figure().dataset).toEqual({});
    expect([...watch(20)]).toEqual(['blink']);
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
