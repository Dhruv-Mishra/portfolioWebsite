"use client";

import Link from '@/components/RouteLink';
import { MessageCircle, Mic } from 'lucide-react';
import { queueChatHandoff } from '@/lib/chatHandoff';
import { useAppHaptics } from '@/lib/haptics';
import { cn } from '@/lib/utils';
import type {
  VoiceFocus,
  VoiceInvocationSource,
  VoiceInvocationTopic,
} from '@/lib/voiceInvocation';
import { requestVoiceMode } from '@/lib/voiceModeStore';

export interface AskAiButtonProps {
  topic: VoiceInvocationTopic;
  source?: VoiceInvocationSource;
  focus?: VoiceFocus;
  chatPrompt: string;
  label?: string;
  compact?: boolean;
  className?: string;
  onBeforeAction?: (mode: 'chat' | 'voice') => void;
}

export function AskAiButton({
  topic,
  source = 'generic',
  focus,
  chatPrompt,
  label = 'Ask AI Dhruv',
  compact = false,
  className,
  onBeforeAction,
}: AskAiButtonProps) {
  const { tap } = useAppHaptics();

  const handleTalk = () => {
    tap();
    onBeforeAction?.('voice');
    requestVoiceMode({ source, topic, focus });
  };

  const handleChat = () => {
    tap();
    onBeforeAction?.('chat');
    queueChatHandoff(chatPrompt);
  };

  const buttonBase = cn(
    'focus-ring inline-flex items-center gap-1.5 rounded-full font-hand transition-colors cursor-pointer',
    compact ? 'min-h-9 px-3 text-sm' : 'min-h-11 px-3.5 text-sm',
  );

  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        'inline-flex flex-wrap items-center gap-1.5 rounded-full border border-dashed border-[color-mix(in_srgb,var(--c-ink)_32%,transparent)] bg-[color-mix(in_srgb,var(--material-tint,var(--c-paper))_84%,transparent)] p-1 text-[var(--c-ink)] shadow-sm',
        className,
      )}
    >
      {!compact && label ? (
        <span className="pl-2.5 pr-1 font-hand text-sm text-[color-mix(in_srgb,var(--c-ink)_78%,transparent)]">
          {label}
        </span>
      ) : null}
      <button
        type="button"
        onClick={handleTalk}
        data-clickable
        data-voice-launcher
        aria-label={`Talk to AI Dhruv: ${label}`}
        className={cn(
          buttonBase,
          'bg-[color-mix(in_srgb,var(--c-ink)_11%,transparent)] font-semibold text-[var(--c-heading)] hover:bg-[color-mix(in_srgb,var(--c-ink)_18%,transparent)]',
        )}
      >
        <Mic size={14} aria-hidden="true" />
        <span>Talk</span>
      </button>
      <Link
        href="/chat"
        prefetch={false}
        onNavigate={handleChat}
        data-clickable
        aria-label={`Chat with AI Dhruv: ${label}`}
        className={cn(
          buttonBase,
          'text-[var(--c-ink)] hover:bg-[color-mix(in_srgb,var(--c-ink)_10%,transparent)]',
        )}
      >
        <MessageCircle size={14} aria-hidden="true" />
        <span>Chat</span>
      </Link>
    </div>
  );
}
