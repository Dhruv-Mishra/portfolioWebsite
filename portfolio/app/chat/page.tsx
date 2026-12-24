import type { CSSProperties } from 'react';
import StickyNoteChat from '@/components/StickyNoteChat';
import Lettering from '@/components/ui/Lettering';
import title from '@/components/ui/titles/chat.json';

export default function ChatPage() {
  return (
    <div className="h-full overflow-hidden">
      <div
        data-disco-chat-page
        data-disco-motion="breath"
        style={{ '--disco-motion-delay': '140ms' } as CSSProperties}
        className="h-full max-w-3xl mx-auto flex flex-col"
      >
        <StickyNoteChat title={<Lettering title={title} />} />
      </div>
    </div>
  );
}
