import { parseMarks } from '@/lib/markedText';
import './markedText.css';

const MARK_CLASS = { strong: 'mark-strong', highlight: 'mark-highlight', wavy: 'mark-wavy' } as const;

/** Renders `**strong**`, `==highlight==` and `~~wavy~~` marks. */
export function MarkedText({ text }: { text: string }) {
  return parseMarks(text).map((segment, index) => (
    segment.mark
      ? <span key={index} className={MARK_CLASS[segment.mark]}>{segment.text}</span>
      : segment.text
  ));
}
