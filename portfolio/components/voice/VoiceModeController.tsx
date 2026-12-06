"use client";

import dynamic from 'next/dynamic';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useTheme } from 'next-themes';
import { useDiscoActive } from '@/hooks/useStickers';
import { useVoiceModeRequest } from '@/lib/voiceModeStore';
import { SITE_VERSION } from '@/lib/siteVersion';

type VoiceSessionRuntime = typeof import('@/lib/voiceSessionRuntime');

interface VoiceControllerSnapshot {
  active: boolean;
  hud: 'idle' | 'intro' | 'live' | 'exiting';
}

const IDLE_SNAPSHOT: VoiceControllerSnapshot = { active: false, hud: 'idle' };

let cachedRuntime: VoiceSessionRuntime | null = null;
let runtimeImport: Promise<VoiceSessionRuntime> | null = null;
let voiceIntentWarmed = false;

const GEMINI_LIVE_ORIGIN = 'https://generativelanguage.googleapis.com';

function loadVoiceSessionRuntime(): Promise<VoiceSessionRuntime> {
  if (cachedRuntime) return Promise.resolve(cachedRuntime);
  runtimeImport ??= import('@/lib/voiceSessionRuntime')
    .then((mod) => {
      cachedRuntime = mod;
      return mod;
    })
    .catch((error) => {
      runtimeImport = null;
      throw error;
    });
  return runtimeImport;
}

function preconnectGeminiLive(): void {
  if (typeof document === 'undefined' || !document.head) return;
  if (document.head.querySelector(`link[rel="preconnect"][href="${GEMINI_LIVE_ORIGIN}"]`)) return;
  const link = document.createElement('link');
  link.rel = 'preconnect';
  link.href = GEMINI_LIVE_ORIGIN;
  link.crossOrigin = '';
  document.head.appendChild(link);
}

function preloadVoiceCaptureWorklet(): void {
  if (typeof document === 'undefined' || !document.head) return;
  const href = `/voice/voice-capture-processor.js?v=${SITE_VERSION}`;
  if (document.head.querySelector(`link[rel="preload"][href="${href}"]`)) return;
  const link = document.createElement('link');
  link.rel = 'preload';
  link.as = 'script';
  link.href = href;
  document.head.appendChild(link);
}

function warmVoiceIntent(): void {
  if (voiceIntentWarmed) return;
  voiceIntentWarmed = true;
  preconnectGeminiLive();
  preloadVoiceCaptureWorklet();
  void loadVoiceSessionRuntime().catch(() => {
    voiceIntentWarmed = false;
  });
  void import('@/components/voice/VoiceStage').catch(() => {});
}

function subscribeIdle(): () => void {
  return () => {};
}

function getIdleSnapshot(): VoiceControllerSnapshot {
  return IDLE_SNAPSHOT;
}

const VoiceStage = dynamic(() => import('@/components/voice/VoiceStage'), {
  ssr: false,
  loading: () => null,
});

export default function VoiceModeController() {
  const router = useRouter();
  const pathname = usePathname();
  const { setTheme, resolvedTheme } = useTheme();
  const discoActive = useDiscoActive();
  const request = useVoiceModeRequest();
  const [runtime, setRuntime] = useState<VoiceSessionRuntime | null>(cachedRuntime);
  const snapshot = useSyncExternalStore(
    runtime ? runtime.subscribeVoiceSession : subscribeIdle,
    runtime ? runtime.getVoiceSessionSnapshot : getIdleSnapshot,
    runtime ? runtime.getServerVoiceSessionSnapshot : getIdleSnapshot,
  );

  useEffect(() => {
    if (voiceIntentWarmed) return;
    const onIntent = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Element) || !target.closest('[data-voice-launcher]')) return;
      warmVoiceIntent();
      detach();
    };
    const detach = () => {
      document.removeEventListener('pointerover', onIntent, true);
      document.removeEventListener('focusin', onIntent, true);
      document.removeEventListener('pointerdown', onIntent, true);
    };
    document.addEventListener('pointerover', onIntent, { capture: true, passive: true });
    document.addEventListener('focusin', onIntent, { capture: true, passive: true });
    document.addEventListener('pointerdown', onIntent, { capture: true, passive: true });
    return detach;
  }, []);

  useEffect(() => {
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;
    const shouldLoad = request === 'enter' || cachedRuntime !== null || runtimeImport !== null;
    const shouldRetry = request === 'enter' || runtimeImport !== null;

    if (!shouldLoad) return;
    if (request === 'enter') preconnectGeminiLive();

    const tryLoad = () => {
      void loadVoiceSessionRuntime().then((mod) => {
        if (!cancelled) setRuntime(mod);
      }).catch(() => {
        if (cancelled || !shouldRetry || attempts >= 2) return;
        attempts += 1;
        retryTimer = setTimeout(tryLoad, 400);
      });
    };

    tryLoad();
    return () => {
      cancelled = true;
      if (retryTimer !== null) clearTimeout(retryTimer);
    };
  }, [request]);

  useEffect(() => {
    if (!runtime) return;
    runtime.bindVoiceSessionHost({
      router,
      setTheme: next => setTheme(next),
      resolvedTheme,
      pathname,
      discoActive,
    });
  }, [discoActive, pathname, resolvedTheme, router, runtime, setTheme]);

  useEffect(() => {
    if (!runtime) return;
    if (snapshot.active) {
      document.documentElement.dataset.voiceMode = snapshot.hud === 'idle' ? 'intro' : snapshot.hud;
    } else {
      delete document.documentElement.dataset.voiceMode;
    }
    window.dispatchEvent(new CustomEvent('voice-mode:change'));
    return () => {
      if (!runtime.getVoiceSessionSnapshot().active) {
        delete document.documentElement.dataset.voiceMode;
        window.dispatchEvent(new CustomEvent('voice-mode:change'));
      }
    };
  }, [runtime, snapshot.active, snapshot.hud]);

  if (!snapshot.active) return null;
  return <VoiceStage />;
}
