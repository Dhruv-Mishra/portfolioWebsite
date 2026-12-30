import type { CSSProperties } from 'react';
import { cn } from '@/lib/utils';
import './lettering.css';

/** A title drawn by scripts/build-lettering.py; there is one JSON file per page in components/ui/titles. */
export interface Title {
  text: string;
  /** Width of the widest row, in shares of the title's size. */
  widest: number;
  rows: { tone: string; size: number; tuck: number; rise: number; letters: { d: string; width: number; turn: number; sit: number; kern: number; gap?: number }[] }[][];
}

/** Room around each glyph for its line and the copy behind it. */
const PAD = 14;
const HEIGHT = 100;
/** Slanted strokes across the widest letter; each letter shows the part inside its own outline. */
const HATCH = Array.from({ length: 22 }, (_, i) => `M${i * 9 - 58 + (i * 7) % 4} ${112 + (i * 5) % 4}l${61 + (i * 3) % 6}-${122 + (i * 11) % 6}`).join('');

/**
 * A page title lettered by hand in whatever the page is made of: chalk on the board, wool on canvas, pen and marker on
 * paper. The letters drop in one after another, squash, and settle. It is all server-rendered SVG and CSS, coloured per
 * surface in lettering.css. `onPaper` keeps the pen and marker everywhere, for titles on a note.
 */
export default function Lettering({ title, onPaper = false, className }: { title: Title; onPaper?: boolean; className?: string }) {
  let index = 0;
  return (
    <span className={cn('lettering', className)} data-on={onPaper ? 'paper' : undefined} style={{ '--widest': title.widest } as CSSProperties} data-disco-motion="wiggle">
      <span className="sr-only">{title.text}</span>
      {title.rows.map((row, r) => (
        <span key={r} aria-hidden="true" className="lettering-row">
          {row.map((word, w) => (
            <span key={w} className="lettering-word" data-tone={word.tone} data-raised={word.rise > 0 || undefined} style={{ '--share': word.size, '--tuck': word.tuck, '--rise': word.rise } as CSSProperties}>
              {word.letters.map((letter) => {
                const i = index++;
                const id = `letter-${i}`;
                const width = letter.width + PAD * 2;
                return (
                  <span
                    key={i}
                    className="lettering-letter"
                    style={{ '--i': i, '--tilt': `${letter.turn}deg`, '--sit': `${letter.sit}%`, '--w': width / HEIGHT, '--kern': letter.kern / HEIGHT, '--gap': letter.gap ? 0.36 : 0 } as CSSProperties}
                  >
                    <svg viewBox={`${-PAD} ${-PAD} ${width} ${HEIGHT + PAD * 2}`} strokeLinejoin="round" strokeLinecap="round">
                      <defs>
                        <path id={id} d={letter.d} />
                        {i === 0 ? <path id="letter-hatch" d={HATCH} /> : null}
                        <clipPath id={`${id}-clip`}><use href={`#${id}`} /></clipPath>
                      </defs>
                      <use href={`#${id}`} className="letter-cast" transform="translate(6 7)" />
                      <use href={`#${id}`} className="letter-ground" />
                      <g clipPath={`url(#${id}-clip)`}>
                        <use href={`#${id}`} className="letter-colour" transform="translate(-3 -5)" />
                        <use href="#letter-hatch" className="letter-hatch" />
                        <use href="#letter-hatch" className="letter-hatch letter-ply" />
                      </g>
                      <use href={`#${id}`} className="letter-outline" />
                      <use href={`#${id}`} className="letter-outline letter-second-pass" transform="translate(1.5 -1) rotate(.7)" />
                    </svg>
                  </span>
                );
              })}
            </span>
          ))}
        </span>
      ))}
    </span>
  );
}
