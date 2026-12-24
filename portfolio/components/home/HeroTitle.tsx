import type { CSSProperties } from 'react';
import lines from '@/components/home/heroLetters.json';
import './hero-title.css';

/** Room around each glyph for its ink line and the block behind it. */
const PAD = 14;
const HEIGHT = 100;
/** A hand-set wobble per letter: rotation in degrees, and how far it sits off the baseline. */
const WOBBLE = [[-6, 2], [3, -3], [-2, 4], [-5, 0], [6, 3], [-3, 0], [4, -4], [-4, 3], [3, -2], [-3, 2], [8, -3]] as const;

const LETTERS_BEFORE = lines.map((_, line) => lines.slice(0, line).reduce((count, letters) => count + letters.length, 0));

/**
 * The home title as cartoon lettering: each letter is an inked block with one hard shade, and they drop in from above
 * the page one after another, squash, and settle. All of it is server-rendered SVG and CSS (scripts/build-hero-letters.py
 * draws the outlines), coloured per theme in hero-title.css.
 */
export default function HeroTitle() {
  return (
    <h1 className="hero-title" data-disco-motion="wiggle">
      <span className="sr-only">Who is Dhruv?</span>
      {lines.map((letters, line) => (
        <span key={line} aria-hidden="true" className="hero-line" data-line={line}>
          {letters.map((letter, column) => {
            const index = LETTERS_BEFORE[line] + column;
            const id = `hero-${index}`;
            const [tilt, drop] = WOBBLE[index];
            const width = letter.width + PAD * 2;
            return (
              <span
                key={id}
                className="hero-letter"
                style={{ '--i': index, '--tilt': `${tilt}deg`, '--sit': `${drop}%`, '--w': width / HEIGHT, '--pad': PAD / HEIGHT } as CSSProperties}
              >
                <svg viewBox={`${-PAD} ${-PAD} ${width} ${HEIGHT + PAD * 2}`} strokeLinejoin="round">
                  <defs>
                    <path id={id} d={letter.d} />
                    <clipPath id={`${id}-clip`}><use href={`#${id}`} /></clipPath>
                  </defs>
                  <use href={`#${id}`} className="hero-block" transform="translate(5 7)" />
                  <use href={`#${id}`} className="hero-ink" />
                  <use href={`#${id}`} className="hero-shade" />
                  <g clipPath={`url(#${id}-clip)`}><use href={`#${id}`} className="hero-face" transform="translate(-4 -7)" /></g>
                </svg>
              </span>
            );
          })}
        </span>
      ))}
    </h1>
  );
}
