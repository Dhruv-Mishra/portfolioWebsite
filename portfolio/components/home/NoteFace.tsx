import type { ComponentType, SVGProps } from 'react';
import { TapeStrip } from '@/components/ui/TapeStrip';
import { cn } from '@/lib/utils';

export type NoteTone = 'blue' | 'yellow' | 'coral' | 'card';

const TONES: Record<NoteTone, { paper: string; icon: string; label: string }> = {
  blue: {
    paper: 'bg-[var(--c-note-blue)]',
    icon: 'text-indigo-600/80 dark:text-indigo-200/80',
    label: 'text-indigo-950 dark:text-indigo-50',
  },
  yellow: {
    paper: 'bg-paper-yellow',
    icon: 'text-indigo-500/80',
    label: 'text-gray-800',
  },
  coral: {
    paper: 'bg-paper-coral dark:bg-paper-coral-dark',
    icon: 'text-rose-500/80 dark:text-rose-300/80',
    label: 'text-gray-800 dark:text-gray-100',
  },
  /** A white index card, like the resume on the About board. */
  card: {
    paper: 'bg-[var(--c-polaroid)]',
    icon: 'text-red-600/80',
    label: 'text-gray-800',
  },
};

/** The taped sticky-note face shared by note buttons and note links; the parent owns semantics and the `group`. */
export function NoteFace({ icon: Icon, iconClassName = 'size-5', label, tone, className }: { icon: ComponentType<SVGProps<SVGSVGElement>>; iconClassName?: string; label: string; tone: NoteTone; className?: string }) {
  const t = TONES[tone];
  return (
    <span
      className={cn(
        'paper-texture relative flex min-h-11 items-center gap-2.5 px-4 py-2.5 shadow-sticker md:px-5 md:py-3 transition-transform duration-300 ease-paper md:group-hover:rotate-0',
        t.paper,
        className,
      )}
    >
      <TapeStrip size="sm" className="-top-2.5 h-4 w-12 md:h-4 md:w-14" />
      <Icon aria-hidden="true" className={cn('wiggle-icon shrink-0', iconClassName, t.icon)} strokeWidth={1.8} />
      <span className={cn('font-hand text-base leading-tight md:text-lg', t.label)}>{label}</span>
    </span>
  );
}
