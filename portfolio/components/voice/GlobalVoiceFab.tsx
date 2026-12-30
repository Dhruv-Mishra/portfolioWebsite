'use client';

import { usePathname } from 'next/navigation';
import DhruvFace from '@/components/voice/DhruvFace';
import { requestVoiceMode } from '@/lib/voiceModeStore';
import { topicFromPath } from '@/lib/voiceInvocation';

/** "Talk to AI Dhruv" launcher in the site dock. */
export default function GlobalVoiceFab({ className }: { className?: string }) {
  const pathname = usePathname();
  return (
    <button
      type="button"
      onClick={() => requestVoiceMode({ source: 'nav', topic: topicFromPath(pathname) })}
      data-voice-launcher
      aria-label="Talk to AI Dhruv"
      className={className}
    >
      <DhruvFace className="size-8" />
      Talk
    </button>
  );
}
