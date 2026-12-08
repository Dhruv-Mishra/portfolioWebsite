"use client";

import type { Ref } from "react";
import dynamic from "next/dynamic";
import { useNearViewport } from "@/hooks/useNearViewport";
import { SKETCH_RADIUS, TERMINAL_COLORS } from "@/lib/designTokens";

const SHELL_STYLE = { borderRadius: SKETCH_RADIUS.terminal, backgroundColor: TERMINAL_COLORS.bg } as const;
const HEADER_STYLE = { backgroundColor: TERMINAL_COLORS.headerBg } as const;

// Same footprint as the real terminal, so the client-only swap neither flashes nor shifts layout.
function TerminalPlaceholder({ ref }: { ref?: Ref<HTMLDivElement> }) {
  return (
    <div ref={ref} aria-hidden="true" className={`mx-auto w-full max-w-[var(--c-terminal-max-w)] overflow-hidden border-[3px] ${TERMINAL_COLORS.border}`} style={SHELL_STYLE}>
      <div className={`h-[3.25rem] border-b-2 md:h-[3.5rem] ${TERMINAL_COLORS.headerBorder}`} style={HEADER_STYLE} />
      <div className="h-[var(--c-terminal-h)] md:h-[var(--c-terminal-h-md)]" />
    </div>
  );
}

const TerminalIslandInner = dynamic(
  () =>
    import("@/components/TerminalIslandInner").then((mod) => {
      const Inner = mod.default;
      return function RevealedTerminalIsland() {
        return (
          <div className="w-full animate-island-reveal">
            <Inner />
          </div>
        );
      };
    }),
  {
    loading: () => <TerminalPlaceholder />,
    ssr: false,
  },
);

// TerminalProvider is lazily imported inside TerminalIslandInner so mobile does
// not parse `TerminalContext` or allocate the initial transcript until needed.
export default function HomeTerminalIsland() {
  const [placeholderRef, near] = useNearViewport();
  return near ? <TerminalIslandInner /> : <TerminalPlaceholder ref={placeholderRef} />;
}