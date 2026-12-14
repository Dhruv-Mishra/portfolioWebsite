import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import StickyNoteChat, { type StickyNoteChatProps } from '@/components/StickyNoteChat';
import SketchbookCursor from '@/components/SketchbookCursor';
import { __resetTtsVoiceRevisionCacheForTests, useTtsPlayback } from '@/hooks/useTtsPlayback';
import { useCyclingPlaceholder, useTerminalPlaceholder } from '@/hooks/useTerminalPlaceholder';
import type { ChatMessage } from '@/hooks/useStickyChat';
import { getCachedTtsAudio, type CachedTtsAudio } from '@/lib/ttsAudioCache';
import { attachSiteActionResult, requestCloseProject, resetSiteActionHostsForTests, CLOSE_PROJECT_EVENT } from '@/lib/siteActionEvents';
import { PROJECT_SLUG_LIST } from '@/lib/projectSlugs';
import { TIMING_TOKENS } from '@/lib/designTokens';

const state = vi.hoisted(() => ({
  messages: [] as ChatMessage[],
  isLoading: false,
  reducedMotion: false,
  closePanel: vi.fn(),
  useStickyChat: vi.fn(),
}));
vi.mock('next/link', () => ({ default: 'a', useLinkStatus: () => ({ pending: false }) }));
vi.mock('@/components/ChatProjectModal', () => ({ default: (props: { projectSlug: string | null }) => React.createElement('div', { 'data-test-project-modal': '', ...props }) }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('next-themes', () => ({ useTheme: () => ({ resolvedTheme: 'light', setTheme: vi.fn() }) }));
vi.mock('@/hooks/useEffectiveReducedMotion', () => ({ useEffectiveReducedMotion: () => state.reducedMotion }));
vi.mock('@/hooks/useStickyChat', () => ({ useStickyChat: state.useStickyChat }));
vi.mock('@/hooks/useStickers', () => ({
  unlockSticker: vi.fn(), useDiscoActive: () => false, useMatrixEscaped: () => false,
  getEffectiveAudioCategoryVolumeSync: () => 1, subscribeAudioCategoryVolume: () => () => {},
}));
vi.mock('@/lib/haptics', () => ({ useAppHaptics: () => ({
  clear: vi.fn(), closePanel: state.closePanel, error: vi.fn(), externalLink: vi.fn(),
  navigate: vi.fn(), openPanel: vi.fn(), selection: vi.fn(), submit: vi.fn(), success: vi.fn(), warning: vi.fn(),
}) }));
vi.mock('@/lib/soundManager', () => ({ soundManager: { play: vi.fn() } }));
vi.mock('@/lib/userActionJournal', () => ({ appendUserAction: vi.fn() }));
vi.mock('@/lib/voiceBackendPref', () => ({ useVoiceBackendPref: () => ({ pref: 'browser', setPref: vi.fn() }) }));
vi.mock('@/lib/voiceOutputPref', () => ({ useVoiceOutputPref: () => ({ pref: 'server' }) }));
vi.mock('@/lib/speakByDefaultPref', () => ({ useSpeakByDefaultPref: () => ({ enabled: false, setEnabled: vi.fn() }) }));
vi.mock('@/hooks/useVoiceInput', () => ({ useVoiceInput: () => ({ isListening: false, isTranscribing: false, transcript: '', interimTranscript: '' }) }));
vi.mock('@/lib/chatModelPref', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/chatModelPref')>(),
  useChatModelPref: () => ({ modelId: 'test' }),
}));
vi.mock('@/components/PillScrollbar', () => ({ default: () => null }));
vi.mock('@/components/ui/Tooltip', () => ({ Tooltip: ({ children }: { children: React.ReactNode }) => children }));
vi.mock('@/components/ui/Modal', () => ({ Modal: () => null }));
vi.mock('@/components/ui/MicButton', () => ({ MicButton: () => null }));
vi.mock('@/components/ui/ListeningOverlay', () => ({ ListeningOverlay: () => null }));
vi.mock('@/lib/ttsAudioCache', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/ttsAudioCache')>(),
  getCachedTtsAudio: vi.fn(), putCachedTtsAudio: vi.fn().mockResolvedValue(true),
}));

class AudioSourceMock {
  buffer: { length: number; duration: number } | null = null;
  playbackRate = { value: 1 };
  onended: (() => void) | null = null;
  connect = vi.fn();
  disconnect = vi.fn();
  start = vi.fn();
  stop = vi.fn();
}
class AudioContextMock {
  static instances: AudioContextMock[] = [];
  sources: AudioSourceMock[] = [];
  state = 'running';
  sampleRate = 24_000;
  currentTime = 0;
  destination = {};
  constructor() { AudioContextMock.instances.push(this); }
  createBufferSource() {
    const source = new AudioSourceMock();
    this.sources.push(source);
    return source;
  }
  createBuffer(_channels: number, length: number, sampleRate: number) {
    const samples = new Float32Array(length);
    return { length, duration: length / sampleRate, getChannelData: () => samples };
  }
  createGain() { return { gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() }; }
  close = vi.fn(async () => { this.state = 'closed'; });
  suspend = vi.fn(async () => { this.state = 'suspended'; });
  resume = vi.fn(async () => { this.state = 'running'; });
}

const renderers: TestRenderer.ReactTestRenderer[] = [];
async function render(element: React.ReactElement, createNodeMock: (element: React.ReactElement) => unknown = () => null) {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => { renderer = TestRenderer.create(element, { createNodeMock }); });
  renderers.push(renderer);
  return renderer;
}
const VOICE_REVISION = 'a'.repeat(64);
const pcmSources = () => AudioContextMock.instances.at(-1)!.sources.filter(source => source.buffer!.length > 1);
function cachedAudio(): CachedTtsAudio {
  return {
    byteLength: 16, cacheKey: 'cached', chunks: [new ArrayBuffer(8), new ArrayBuffer(8)],
    codec: 'pcm_s16le', createdAt: 0, lastAccessedAt: 0, messageId: 'reply', messageIds: ['reply'],
    sampleRate: 24_000, speed: 1, spokenText: 'Hello.', textHash: 'hash', version: 'v8', voice: 'custom-dhruv',
  };
}
let playback!: ReturnType<typeof useTtsPlayback>;
function PlaybackHarness() {
  const value = useTtsPlayback();
  React.useLayoutEffect(() => { playback = value; }, [value]);
  return null;
}

beforeEach(() => {
  vi.clearAllMocks();
  __resetTtsVoiceRevisionCacheForTests();
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('React', React);
  vi.stubGlobal('window', Object.assign(new EventTarget(), {
    location: { search: '', href: 'https://whoisdhruv.com/' }, AudioContext: AudioContextMock,
    matchMedia: () => ({ matches: true }), innerWidth: 1200, innerHeight: 800,
  }));
  vi.stubGlobal('document', Object.assign(new EventTarget(), {
    documentElement: { dataset: {} }, querySelector: () => null,
  }));
  vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockResolvedValue(Response.json({ voiceRevision: VOICE_REVISION })));
  vi.stubGlobal('ResizeObserver', undefined);
  vi.stubGlobal('IntersectionObserver', undefined);
  AudioContextMock.instances = [];
  state.messages = [];
  state.isLoading = false;
  state.reducedMotion = false;
  state.useStickyChat.mockImplementation(() => ({
    messages: state.messages, isLoading: state.isLoading, error: null, rateLimitRemaining: null,
    sendMessage: vi.fn(), retryMessage: vi.fn(), sendHardcoded: vi.fn(), clearMessages: vi.fn(),
    markOpenUrlsFailed: vi.fn(), fetchSuggestions: vi.fn(), suggestions: [], isSuggestionsLoading: false,
  }));
  vi.mocked(getCachedTtsAudio).mockResolvedValue(cachedAudio());
});
afterEach(async () => {
  for (const renderer of renderers.splice(0)) await act(async () => renderer.unmount());
  resetSiteActionHostsForTests();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('TTS playback speed', () => {
  it('updates the active merged cached PCM buffer live without restarting it', async () => {
    await render(React.createElement(PlaybackHarness));
    await act(async () => { await playback.toggle('reply', 'Hello.'); });
    const [source] = pcmSources();
    expect(pcmSources()).toHaveLength(1);
    expect(playback.status).toBe('playing');
    await act(async () => playback.setPlaybackSpeed(1.5));
    expect(source.playbackRate.value).toBe(1.5);
    expect(playback.playbackSpeed).toBe(1.5);
    expect(source.start).toHaveBeenCalledOnce();
    expect(source.stop).not.toHaveBeenCalled();
    expect(getCachedTtsAudio).toHaveBeenCalledOnce();
    await act(async () => source.onended!());
    expect(playback.status).toBe('idle');
  });

  it('keeps a cached buffer paused while changing its rate, then resumes that same buffer', async () => {
    await render(React.createElement(PlaybackHarness));
    await act(async () => { await playback.toggle('reply', 'Hello.'); });
    const [source] = pcmSources();
    await act(async () => { await playback.toggle('reply', 'Hello.'); });
    await act(async () => playback.setPlaybackSpeed(2));
    expect(playback.status).toBe('paused');
    expect(source.playbackRate.value).toBe(2);
    await act(async () => { await playback.toggle('reply', 'Hello.'); });
    expect(playback.status).toBe('playing');
    expect(pcmSources()).toEqual([source]);
    expect(source.start).toHaveBeenCalledOnce();
  });

  it('reuses the memoized voice revision across plays without repeat GET /api/tts calls', async () => {
    await render(React.createElement(PlaybackHarness));
    await act(async () => { await playback.toggle('reply-1', 'Hello.'); });
    await act(async () => { await playback.toggle('reply-2', 'Hello.'); });
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);
  });

  it('does not retime scheduled multi-buffer PCM, but updates the last buffer after the others end', async () => {
    vi.mocked(getCachedTtsAudio).mockResolvedValue(null);
    const frames = [
      { type: 'ready', voiceRevision: VOICE_REVISION },
      { type: 'chunk', audioBase64: 'AAAAAAAAAAA=' },
      { type: 'chunk', audioBase64: 'AAAAAAAAAAA=' },
      { type: 'done' },
    ].map(frame => JSON.stringify(frame)).join('\n');
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ voiceRevision: VOICE_REVISION }))
      .mockResolvedValueOnce(new Response(frames));
    await render(React.createElement(PlaybackHarness));
    await act(async () => { await playback.toggle('reply', 'Hello.'); });
    const [first, last] = pcmSources();
    expect(pcmSources()).toHaveLength(2);
    await act(async () => playback.setPlaybackSpeed(2));
    expect([first.playbackRate.value, last.playbackRate.value]).toEqual([1, 1]);
    await act(async () => first.onended!());
    await act(async () => playback.setPlaybackSpeed(1.25));
    expect(last.playbackRate.value).toBe(1.25);
  });

  it('leaves the current buffer untouched while streaming and applies the new rate to future chunks', async () => {
    vi.mocked(getCachedTtsAudio).mockResolvedValue(null);
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({ start(value) { controller = value; } });
    const enqueue = (frame: object) => controller.enqueue(new TextEncoder().encode(JSON.stringify(frame) + '\n'));
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ voiceRevision: VOICE_REVISION }))
      .mockResolvedValueOnce(new Response(stream));
    await render(React.createElement(PlaybackHarness));
    let started!: Promise<void>;
    await act(async () => {
      started = playback.toggle('reply', 'Hello.');
      enqueue({ type: 'ready', voiceRevision: VOICE_REVISION });
      enqueue({ type: 'chunk', audioBase64: 'AAAAAAAAAAA=' });
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(pcmSources()).toHaveLength(1);
    const [first] = pcmSources();
    await act(async () => playback.setPlaybackSpeed(2));
    expect(first.playbackRate.value).toBe(1);
    await act(async () => {
      enqueue({ type: 'chunk', audioBase64: 'AAAAAAAAAAA=' });
      enqueue({ type: 'done' });
      controller.close();
      await started;
    });
    expect(pcmSources().map(source => source.playbackRate.value)).toEqual([1, 2]);
  });
});

describe('chat project-close event ownership', () => {
  it.each(['page', 'home'] as const)('ignores close events with no project modal in the %s variant', async (variant) => {
    const view = await render(React.createElement<StickyNoteChatProps>(StickyNoteChat, { variant }));
    expect(view.root.findByProps({ 'data-variant': variant })).toBeDefined();
    expect(state.useStickyChat).toHaveBeenCalledWith({ allowHandoff: variant !== 'home' });
    expect(requestCloseProject()).toEqual({ handled: false });
    expect(state.closePanel).not.toHaveBeenCalled();
    const result = { ok: true, spokenText: 'Closed by the project page.' };
    window.addEventListener(CLOSE_PROJECT_EVENT, event => attachSiteActionResult(event, result), { once: true });
    expect(requestCloseProject()).toEqual({ handled: true, result });
    expect(state.closePanel).not.toHaveBeenCalled();
  });

  it('preserves chat placeholder timing and Thinking... while loading', async () => {
    const node = placeholderNode();
    const view = await render(React.createElement<StickyNoteChatProps>(StickyNoteChat, { variant: 'home' }),
      ({ props }) => (props as { className?: string }).className === 'chat-placeholder' ? node : null);
    await act(async () => { await vi.advanceTimersByTimeAsync(TIMING_TOKENS.initialDelay + TIMING_TOKENS.placeholderTypeSpeed - 1); });
    expect(node.textContent).toBe('');
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(node.textContent).toBe('P');
    const phrase = 'Pass a note...';
    await vi.advanceTimersByTimeAsync(TIMING_TOKENS.placeholderTypeSpeed * (phrase.length - 1));
    expect(node.textContent).toBe(phrase);
    await vi.advanceTimersByTimeAsync(TIMING_TOKENS.pauseExtra + TIMING_TOKENS.placeholderEraseSpeed - 1);
    expect(node.textContent).toBe(phrase);
    await vi.advanceTimersByTimeAsync(1);
    expect(node.textContent).toBe(phrase.slice(0, -1));
    await vi.advanceTimersByTimeAsync(TIMING_TOKENS.placeholderEraseSpeed * (phrase.length - 1));
    expect(node.textContent).toBe('');
    await vi.advanceTimersByTimeAsync(TIMING_TOKENS.pauseShort + TIMING_TOKENS.placeholderTypeSpeed - 1);
    expect(node.textContent).toBe('');
    await vi.advanceTimersByTimeAsync(1);
    expect(node.textContent).toBe('A');
    state.isLoading = true;
    await act(async () => view.update(React.createElement<StickyNoteChatProps>(StickyNoteChat, { variant: 'home' })));
    expect(view.root.findByType('textarea').props.disabled).toBe(true);
    expect(node.textContent).toBe('Thinking...');
  });

  it('replaces filler immediately with streamed text but does not run an action until the final reply', async () => {
    const chat = () => React.createElement<StickyNoteChatProps>(StickyNoteChat, { variant: 'home' });
    const reply: ChatMessage = { id: 'stream', role: 'assistant', content: 'Thinking...', isFiller: true, timestamp: 0 };
    state.messages = [reply];
    state.isLoading = true;
    const view = await render(chat());
    const note = () => view.root.findByProps({ className: 'chat-note-text' });
    expect(note().findByType('span').children).toEqual(['Thinking...']);
    const partial = { ...reply, content: 'Opening', isFiller: false, projectSlug: PROJECT_SLUG_LIST[0], isStreaming: true };
    state.messages = [partial];
    await act(async () => view.update(chat()));
    expect(note().findByType('span').children).toEqual(['Opening']);
    expect(view.root.findAllByProps({ 'data-test-project-modal': '' })).toHaveLength(0);
    state.isLoading = false;
    state.messages = [{ ...partial, content: 'Opening.', isStreaming: false }];
    await act(async () => view.update(chat()));
    expect(note().findByType('span').children).toEqual(['Opening.']);
    expect(view.root.findByProps({ 'data-test-project-modal': '' }).props.projectSlug).toBe(PROJECT_SLUG_LIST[0]);
  });

  it('claims close only while its project modal is open, including after reopening', async () => {
    const view = await render(React.createElement<StickyNoteChatProps>(StickyNoteChat, { variant: 'home' }));
    for (const id of ['project-one', 'project-two']) {
      state.messages = [{ id, role: 'assistant', content: 'Opening.', timestamp: 0, projectSlug: PROJECT_SLUG_LIST[0] }];
      await act(async () => view.update(React.createElement<StickyNoteChatProps>(StickyNoteChat, { variant: 'home' })));
      expect(view.root.findByProps({ 'data-test-project-modal': '' }).props.projectSlug).toBe(PROJECT_SLUG_LIST[0]);
      await act(async () => {
        expect(requestCloseProject()).toEqual({ handled: true, result: { ok: true, spokenText: 'Closing that project.' } });
      });
      expect(view.root.findByProps({ 'data-test-project-modal': '' }).props.projectSlug).toBeNull();
      expect(requestCloseProject()).toEqual({ handled: false });
    }
    expect(state.closePanel).toHaveBeenCalledTimes(2);
  });
});

const hints = ['ab', 'cd'] as const;
function PlaceholderHarness({ active = true, mounted = true }: { active?: boolean; mounted?: boolean }) {
  const ref = useCyclingPlaceholder(hints, active, { inactiveText: 'Thinking...' });
  return mounted ? React.createElement('span', { ref }) : null;
}
function TerminalPlaceholderHarness({ active = true }: { active?: boolean }) {
  const ref = useTerminalPlaceholder(active);
  return React.createElement('span', { ref });
}
function placeholderNode() { return { textContent: '', parentElement: { dataset: {} as Record<string, string> } }; }

describe('shared cycling placeholder', () => {
  it('reattaches and resumes typing when the placeholder span unmounts and remounts', async () => {
    let current = placeholderNode();
    const view = await render(React.createElement(PlaceholderHarness, { active: true, mounted: true }), () => current);
    await act(async () => { await vi.advanceTimersByTimeAsync(TIMING_TOKENS.initialDelay); });
    expect(current.textContent).toBe('a');
    await act(async () => view.update(React.createElement(PlaceholderHarness, { active: true, mounted: false })));
    current = placeholderNode();
    await act(async () => view.update(React.createElement(PlaceholderHarness, { active: true, mounted: true })));
    await act(async () => { await vi.advanceTimersByTimeAsync(TIMING_TOKENS.initialDelay); });
    expect(current.textContent).toBe('a');
  });

  it('preserves terminal typing, pause, erase and cursor timing', async () => {
    const node = placeholderNode();
    await render(React.createElement(TerminalPlaceholderHarness), () => node);
    const phrase = 'try "help"…';
    await vi.advanceTimersByTimeAsync(TIMING_TOKENS.initialDelay - 1);
    expect(node.textContent).toBe('');
    await vi.advanceTimersByTimeAsync(1);
    expect(node.textContent).toBe('t');
    expect(node.parentElement.dataset.typing).toBe('true');
    await vi.advanceTimersByTimeAsync(TIMING_TOKENS.placeholderTypeSpeed * (phrase.length - 1));
    expect(node.textContent).toBe(phrase);
    expect(node.parentElement.dataset.typing).toBe('false');
    await vi.advanceTimersByTimeAsync(TIMING_TOKENS.pauseExtra);
    expect(node.textContent).toBe(phrase.slice(0, -1));
    expect(node.parentElement.dataset.typing).toBe('true');
    await vi.advanceTimersByTimeAsync(TIMING_TOKENS.placeholderEraseSpeed * (phrase.length - 1));
    expect(node.textContent).toBe('');
    expect(node.parentElement.dataset.typing).toBe('false');
    await vi.advanceTimersByTimeAsync(TIMING_TOKENS.pauseShort);
    expect(node.textContent).toBe('t');
  });

  it('keeps the terminal first hint static when inactive or reduced', async () => {
    const node = placeholderNode();
    const view = await render(React.createElement(TerminalPlaceholderHarness, { active: false }), () => node);
    expect(node.textContent).toBe('try "help"…');
    state.reducedMotion = true;
    await act(async () => view.update(React.createElement(TerminalPlaceholderHarness)));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(node.textContent).toBe('try "help"…');
  });

  it('parks offscreen typing until visible and disconnects on unmount', async () => {
    let notify!: (entries: Array<{ isIntersecting: boolean }>) => void;
    const disconnect = vi.fn();
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: typeof notify) { notify = callback; }
      observe() {}
      disconnect = disconnect;
    });
    const node = placeholderNode();
    const view = await render(React.createElement(PlaceholderHarness), () => node);
    await vi.advanceTimersByTimeAsync(TIMING_TOKENS.initialDelay);
    expect(node.textContent).toBe('a');
    notify([{ isIntersecting: false }]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(node.textContent).toBe('a');
    notify([{ isIntersecting: true }]);
    expect(node.textContent).toBe('ab');
    await act(async () => view.unmount());
    expect(disconnect).toHaveBeenCalledOnce();
    expect(node.parentElement.dataset.typing).toBe('false');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(node.textContent).toBe('ab');
  });

  it('shows static hints under effective reduced motion and retains the loading placeholder', async () => {
    const node = placeholderNode();
    const view = await render(React.createElement(PlaceholderHarness), () => node);
    await vi.advanceTimersByTimeAsync(TIMING_TOKENS.initialDelay);
    state.reducedMotion = true;
    await act(async () => view.update(React.createElement(PlaceholderHarness)));
    expect(node.textContent).toBe('ab');
    expect(node.parentElement.dataset.typing).toBe('false');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(node.textContent).toBe('ab');
    await act(async () => view.update(React.createElement(PlaceholderHarness, { active: false })));
    expect(node.textContent).toBe('Thinking...');
  });
});

// Minimal DOM nodes preserve the Element/HTMLElement distinction without adding a DOM dependency.
class ElementMock {
  style = { transform: '', opacity: '' };
  constructor(readonly tagName: string, readonly parent: ElementMock | null = null) {}
  closest(selector: string): ElementMock | null {
    if (this.tagName.toLowerCase() === selector) return this;
    return this.parent?.closest(selector) ?? null;
  }
}
class HTMLElementMock extends ElementMock {}

it.each(['A', 'BUTTON'])('detects SVG hover inside %s and resets on a noninteractive SVG', async (tagName) => {
  vi.stubGlobal('Element', ElementMock);
  vi.stubGlobal('HTMLElement', HTMLElementMock);
  let frame: FrameRequestCallback | null = null;
  vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => { frame = callback; return 1; }));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  const cursor = new HTMLElementMock('DIV');
  const ctx = { clearRect: vi.fn(), setTransform: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), quadraticCurveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn() };
  const canvas = { style: {}, width: 0, height: 0, getContext: () => ctx };
  await render(React.createElement(SketchbookCursor), ({ type, props }) => type === 'canvas' ? canvas : (props as { style?: { transform?: string } }).style?.transform ? cursor : null);
  expect(document.documentElement.dataset.customCursor).toBeUndefined();
  const settleFrames = () => {
    for (let i = 0; i < 20 && frame; i++) {
      const next = frame;
      frame = null;
      next(performance.now());
    }
  };
  const move = (target: ElementMock) => {
    const event = new Event('pointermove');
    Object.defineProperties(event, { target: { value: target }, clientX: { value: 20 }, clientY: { value: 30 } });
    window.dispatchEvent(event);
    settleFrames();
  };
  const icon = new ElementMock('svg', new HTMLElementMock(tagName));
  expect(icon).not.toBeInstanceOf(HTMLElementMock);
  move(new ElementMock('path', icon));
  expect(document.documentElement.dataset.customCursor).toBe('ready');
  expect(cursor.style.opacity).toBe('1');
  expect(cursor.style.transform).toContain('scale(1.22)');
  move(new ElementMock('svg'));
  expect(cursor.style.transform).toContain('scale(1)');
});
