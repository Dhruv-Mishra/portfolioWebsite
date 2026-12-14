"use client";

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { useTheme } from 'next-themes';
import { useDiscoActive } from '@/hooks/useStickers';
import { DialogStatus } from '@/components/ui/DeferredDialog';
import { canWarmNoncriticalAssets } from '@/lib/networkHints';
import { requestVoiceModeExit, useVoiceModeRequest } from '@/lib/voiceModeStore';
import { SITE_VERSION } from '@/lib/siteVersion';

interface VoiceControllerSnapshot {
  active: boolean;
  hud: 'idle' | 'intro' | 'live' | 'exiting';
}

const IDLE_SNAPSHOT: VoiceControllerSnapshot = { active: false, hud: 'idle' };

const GEMINI_LIVE_ORIGIN = 'https://generativelanguage.googleapis.com';

// Do not start capture until the call controls are available too.
async function loadVoice() {
  const [runtime, { default: Stage }] = await Promise.all([
    import('@/lib/voiceSessionRuntime'),
    import('@/components/voice/VoiceStage'),
  ]);
  return { runtime, Stage };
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

function subscribeIdle(): () => void {
  return () => {};
}

function getIdleSnapshot(): VoiceControllerSnapshot {
  return IDLE_SNAPSHOT;
}

export default function VoiceModeController() {
  const router = useRouter();
  const pathname = usePathname();
  const { setTheme, resolvedTheme } = useTheme();
  const discoActive = useDiscoActive();
  const request = useVoiceModeRequest();
  const [voice, setVoice] = useState<Awaited<ReturnType<typeof loadVoice>> | 'failed' | null>(null);
  const runtime = voice && voice !== 'failed' ? voice.runtime : null;
  const snapshot = useSyncExternalStore(
    runtime ? runtime.subscribeVoiceSession : subscribeIdle,
    runtime ? runtime.getVoiceSessionSnapshot : getIdleSnapshot,
    runtime ? runtime.getServerVoiceSessionSnapshot : getIdleSnapshot,
  );

  useEffect(() => {
    const onIntent = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Element) || !target.closest('[data-voice-launcher]')) return;
      if (!canWarmNoncriticalAssets()) return;
      detach();
      preconnectGeminiLive();
      preloadVoiceCaptureWorklet();
      void loadVoice().catch(error => console.warn('Voice preload failed:', error));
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
    if (request !== 'enter' || voice) return;
    preconnectGeminiLive();
    preloadVoiceCaptureWorklet();
    let cancelled = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;

    const tryLoad = () => {
      void loadVoice().then((loaded) => {
        if (!cancelled) setVoice(loaded);
      }).catch((error) => {
        if (cancelled) return;
        if (attempts++ < 2) {
          retryTimer = setTimeout(tryLoad, 400);
          return;
        }
        console.error('Voice startup failed:', error);
        setVoice('failed');
      });
    };

    tryLoad();
    return () => {
      cancelled = true;
      if (retryTimer !== null) clearTimeout(retryTimer);
    };
  }, [request, voice]);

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

  if (!voice || voice === 'failed') {
    return (
      <DialogStatus
        open={request === 'enter'}
        label="voice chat"
        failed={voice === 'failed'}
        onCancel={() => {
          requestVoiceModeExit();
          setVoice(null);
        }}
      />
    );
  }
  return snapshot.active ? <voice.Stage /> : null;
}
