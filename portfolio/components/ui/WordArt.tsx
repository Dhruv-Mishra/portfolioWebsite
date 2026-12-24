import type { CSSProperties } from 'react';
import localFont from 'next/font/local';
import { cn } from '@/lib/utils';
import './word-art.css';

const sketchLetters = localFont({ src: '../../app/fonts/sketch-letters.woff2', weight: '400', variable: '--font-sketch-letters', display: 'swap', adjustFontFallback: false });

/** What the letters are made of. Each page uses the one that suits what is on it. */
export type WordArtMaterial = 'paper' | 'blueprint' | 'sticky' | 'sticker' | 'ruled' | 'label' | 'marker';

/** Set by hand, then repeated: each letter's turn in degrees and how far it sits off the line, in hundredths of its size. */
const SETTING = [[-4, 2], [3, -3], [-2, 1], [5, -1], [-3, 3], [2, -2], [-5, 0], [4, 2]] as const;

/**
 * A page title in hand-drawn letters. The words are real text in a 3 KB font (scripts/build-title-font.py); word-art.css
 * makes the material and the way the letters arrive. A letter not in the font needs adding to that script.
 */
export default function WordArt({ text, material, className }: { text: string; material: WordArtMaterial; className?: string }) {
  let index = 0;
  return (
    <span className={cn(sketchLetters.variable, 'word-art', className)} data-material={material} data-disco-motion="wiggle">
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className="word-art-line">
        {text.split(' ').map((word, w) => (
          <span key={w} className="word-art-word" style={{ '--word': w } as CSSProperties}>
            {[...word].map((letter) => {
              const i = index++;
              const [turn, sit] = SETTING[i % SETTING.length]!;
              return <span key={i} className="word-art-letter" data-letter={letter} style={{ '--i': i, '--turn': `${turn}deg`, '--sit': `${sit / 100}em` } as CSSProperties}>{letter}</span>;
            })}
          </span>
        ))}
      </span>
    </span>
  );
}
