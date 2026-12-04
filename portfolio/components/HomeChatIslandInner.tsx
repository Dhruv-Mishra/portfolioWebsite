"use client";

import StickyNoteChat from "@/components/StickyNoteChat";

/** Lazy-loaded home chat widget sharing the exact same StickyNoteChat config as /chat. */
export default function HomeChatIslandInner() {
  return <StickyNoteChat variant="home" />;
}
