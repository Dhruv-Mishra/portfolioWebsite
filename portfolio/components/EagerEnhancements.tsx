"use client";

import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { useDesktopOnly } from '@/hooks/useMediaQuery';
import VisitedPagesTrackerMount from '@/components/VisitedPagesTrackerMount';
import DiscoFlagController from '@/components/DiscoFlagController';
import SoundRouteListener from '@/components/SoundRouteListener';
import ClickSoundListener from '@/components/ClickSoundListener';
import AdminPrefsController from '@/components/AdminPrefsController';
import ExperimentalFeaturesController from '@/components/ExperimentalFeaturesController';
import VoiceModeController from '@/components/voice/VoiceModeController';

// Controllers that must be live before the first keystroke or click; desktop-only UI loads on demand.
const HoverTiltController = dynamic(() => import('@/components/HoverTiltController'), { ssr: false });
const ShortcutsOverlayProvider = dynamic(() => import('@/components/ShortcutsOverlayProvider'), { ssr: false });
const DesktopContextMenu = dynamic(() => import('@/components/DesktopContextMenu'), { ssr: false });

const IGNORED_KEYS = new Set(['Unidentified', 'Process', 'Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'AltGraph']);
const INITIAL_REPLAY_KEYS = new Set(['?', 'g', 'G', 't', 'T']);

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export default function EagerEnhancements() {
  const isDesktop = useDesktopOnly();
  const [hybridKeyboard, setHybridKeyboard] = useState<{ detected: boolean; initialKey: string | null }>({
    detected: false,
    initialKey: null,
  });

  // On touch-primary / hybrid devices, stay at 0 KB until a real physical key is pressed outside an input.
  useEffect(() => {
    if (isDesktop || hybridKeyboard.detected) return;
    const onFirstKey = (event: KeyboardEvent) => {
      if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
      if (IGNORED_KEYS.has(event.key)) return;
      if (isEditableElement(event.target)) return;
      window.removeEventListener('keydown', onFirstKey);
      setHybridKeyboard({
        detected: true,
        initialKey: INITIAL_REPLAY_KEYS.has(event.key) ? event.key : null,
      });
    };
    window.addEventListener('keydown', onFirstKey, { passive: true });
    return () => window.removeEventListener('keydown', onFirstKey);
  }, [isDesktop, hybridKeyboard.detected]);

  return (
    <>
      <VisitedPagesTrackerMount />
      <DiscoFlagController />
      <SoundRouteListener />
      <ClickSoundListener />
      {isDesktop ? <HoverTiltController /> : null}
      <AdminPrefsController />
      <ExperimentalFeaturesController />
      <VoiceModeController />
      {isDesktop || hybridKeyboard.detected ? (
        <ShortcutsOverlayProvider
          initialKey={!isDesktop ? hybridKeyboard.initialKey : null}
          allowTouchShortcuts={!isDesktop && hybridKeyboard.detected}
        />
      ) : null}
      {isDesktop ? <DesktopContextMenu /> : null}
    </>
  );
}
