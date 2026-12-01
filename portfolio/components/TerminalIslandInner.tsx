"use client";

import { TerminalProvider } from "@/context/TerminalContext";
import Terminal from "@/components/Terminal";

/** Lazy-loaded home terminal shell so TerminalContext and initial transcript stay out of initial mobile JS. */
export default function TerminalIslandInner() {
  return (
    <TerminalProvider>
      <Terminal />
    </TerminalProvider>
  );
}
