"use client";

import type { Ref } from "react";
import dynamic from "next/dynamic";
import { useNearViewport } from "@/hooks/useNearViewport";
import { SKETCH_RADIUS } from "@/lib/designTokens";

const FRAME_STYLE = { borderRadius: SKETCH_RADIUS.terminal } as const;

// Exact same outer footprint and header height as the mounted widget so swapping causes zero CLS.
function ChatWidgetPlaceholder({
  ref,
  onInteract,
}: {
  ref?: Ref<HTMLDivElement>;
  onInteract?: () => void;
}) {
  return (
    <div
      ref={ref}
      onClick={onInteract}
      onFocus={onInteract}
      aria-label="Pass me a note chat widget loading"
      className="chat-home-wrap relative mx-auto w-full max-w-[var(--c-terminal-max-w)]"
    >
      <div className="chat-home-shadow pointer-events-none absolute inset-0" style={FRAME_STYLE} aria-hidden="true" />
      <div className="chat-home-frame relative overflow-hidden" style={FRAME_STYLE}>
        <div className="chat-home-head">
          <div className="flex min-w-0 items-center gap-2">
            <span aria-hidden="true" className="chat-home-mark hidden font-hand font-bold sm:inline-grid">D</span>
            <h2 id="home-chat-heading" className="truncate font-hand text-lg font-bold leading-tight text-[var(--c-heading)] sm:text-xl md:text-2xl">
              Pass me a note
            </h2>
          </div>
          <span
            aria-hidden="true"
            className="inline-flex h-9 w-24 items-center justify-center rounded-full border border-dashed border-[var(--c-ink)]/25 font-hand text-sm text-[var(--c-ink-muted)]"
          >
            Hear Dhruv
          </span>
        </div>
        <div className="flex h-[var(--c-home-chat-h)] flex-col justify-between p-4 md:h-[var(--c-home-chat-h-md)] md:p-5" aria-hidden="true">
          <div className="max-w-[20rem] rounded-sm border border-[var(--c-ink)]/12 bg-[var(--c-paper)]/45 p-3 font-hand text-sm text-[var(--c-ink-muted)]">
            Setting up the desk…
          </div>
          <div className="h-12 w-full rounded-sm border border-[var(--c-ink)]/15 bg-[var(--c-paper)]/40" />
        </div>
      </div>
    </div>
  );
}

const HomeChatIslandInner = dynamic(
  () =>
    import("@/components/HomeChatIslandInner").then((mod) => {
      const Inner = mod.default;
      return function RevealedHomeChatIsland() {
        return (
          <div className="w-full animate-island-reveal">
            <Inner />
          </div>
        );
      };
    }),
  {
    loading: () => <ChatWidgetPlaceholder />,
    ssr: false,
  },
);

// Lazy-loaded so homepage initial JS does not parse StickyNoteChat, TTS, speech, or chat hooks until scrolled near.
export default function HomeChatIsland() {
  const [placeholderRef, near, mountNow] = useNearViewport();
  return near ? (
    <HomeChatIslandInner />
  ) : (
    <ChatWidgetPlaceholder ref={placeholderRef} onInteract={mountNow} />
  );
}
