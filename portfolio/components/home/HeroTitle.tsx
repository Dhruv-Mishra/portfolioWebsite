import type { CSSProperties } from 'react';
import lines from '@/components/home/heroLetters.json';
import './hero-title.css';

/** Room around each glyph for its line and the copy behind it. */
const PAD = 14;
const HEIGHT = 100;
/** Hand-set per letter: rotation in degrees, how far it sits off the baseline, and how far it moves toward the letter before it. */
const SETTING = [
  [-6, 2, 0], [3, -3, 9], [-2, 4, 3],
  [-5, 0, 0], [6, 3, 0],
  [-3, 0, 0], [4, -4, 0], [-4, 3, 2], [3, -2, 11], [-3, 2, 4], [8, -3, 9],
] as const;
/** Slanted strokes across the widest letter; each letter shows the part inside its own outline. */
const HATCH = Array.from({ length: 22 }, (_, i) => `M${i * 9 - 58 + (i * 7) % 4} ${112 + (i * 5) % 4}l${61 + (i * 3) % 6}-${122 + (i * 11) % 6}`).join('');

const LETTERS_BEFORE = lines.map((_, line) => lines.slice(0, line).reduce((count, letters) => count + letters.length, 0));

function Line({ line }: { line: number }) {
  return (
    <span className="hero-line" data-line={line}>
      {lines[line].map((letter, column) => {
        const index = LETTERS_BEFORE[line] + column;
        const id = `hero-${index}`;
        const [tilt, drop, kern] = SETTING[index];
        const width = letter.width + PAD * 2;
        return (
          <span
            key={id}
            className="hero-letter"
            style={{ '--i': index, '--tilt': `${tilt}deg`, '--sit': `${drop}%`, '--w': width / HEIGHT, '--pad': PAD / HEIGHT, '--kern': kern / HEIGHT } as CSSProperties}
          >
            <svg viewBox={`${-PAD} ${-PAD} ${width} ${HEIGHT + PAD * 2}`} strokeLinejoin="round" strokeLinecap="round">
              <defs>
                <path id={id} d={letter.d} />
                {index === 0 ? <path id="hero-hatch" d={HATCH} /> : null}
                <clipPath id={`${id}-clip`}><use href={`#${id}`} /></clipPath>
              </defs>
              <use href={`#${id}`} className="hero-cast" transform="translate(6 7)" />
              <use href={`#${id}`} className="hero-ground" />
              <g clipPath={`url(#${id}-clip)`}>
                <use href={`#${id}`} className="hero-colour" transform="translate(-3 -5)" />
                <use href="#hero-hatch" className="hero-hatch" />
              </g>
              <use href={`#${id}`} className="hero-outline" />
              <use href={`#${id}`} className="hero-outline hero-second-pass" transform="translate(1.5 -1) rotate(.7)" />
            </svg>
          </span>
        );
      })}
    </span>
  );
}

/**
 * The home title, lettered by hand: chalk outlines hatched in on the board, pen and marker on paper. The letters drop in
 * from above the page one after another, squash, and settle. All of it is server-rendered SVG and CSS
 * (scripts/build-hero-letters.py draws the outlines), coloured per theme in hero-title.css.
 */
export default function HeroTitle() {
  return (
    <h1 className="hero-title" data-disco-motion="wiggle">
      <span className="sr-only">Who is Dhruv?</span>
      <span aria-hidden="true" className="hero-row"><Line line={0} /><Line line={1} /></span>
      <span aria-hidden="true" className="hero-row"><Line line={2} /></span>
    </h1>
  );
}
