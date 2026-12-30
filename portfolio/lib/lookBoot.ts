// Pre-paint boot script pieces for app/layout.tsx only; kept apart so client preference code doesn't bundle them.
import { LOOK_ATTRS, LOOK_KEYS, LOOK_OPTIONS, type LookPrefs } from '@/lib/lookPrefs';

/** Inlined into the pre-paint boot script: `o` is the parsed stored prefs, `e` is <html>. */
export const LOOK_BOOT_SNIPPET = `const L=${JSON.stringify(Object.fromEntries(LOOK_KEYS.map((key) => [key, [LOOK_ATTRS[key], LOOK_OPTIONS[key]]])))};for(const k in L){const[a,v]=L[k];e.dataset[a]=v.includes(o[k])?o[k]:v[0]}`;

/** CSS fetches mask images with CORS, and a preload that doesn't match is downloaded twice. */
const MASK = 'chalk-rub.avif';

/** The textures each page surface paints at first sight (app/look.css), by theme. */
const grain = 'surface-grain.webp';
const board = [grain, 'chalk-smudge-2.avif', MASK];
const FIRST_PAINT_TEXTURES = {
  light: { canvas: ['canvas-weave.webp'], paper: [grain], graph: [] },
  dark: { green: board, black: board, slate: [] },
} as const satisfies { light: Record<LookPrefs['surface'], readonly string[]>; dark: Record<LookPrefs['chalkboard'], readonly string[]> };

// Unconditional HTML preloads would download the dark board even in Save-Data mode.
export const TEXTURE_PRELOAD_SNIPPET = `if(e.dataset.prefPaper==='on'&&!('lite' in e.dataset)){
  const T=${JSON.stringify(FIRST_PAINT_TEXTURES)},t=localStorage.getItem('theme');
  const dark=t==='system'?matchMedia('(prefers-color-scheme: dark)').matches:t!=='light';
  if(!(dark&&e.dataset.paperStock)){
    for(const file of (dark?T.dark[e.dataset.chalkboard]:T.light[e.dataset.surface])){
      const link=document.createElement('link');
      link.rel='preload';link.as='image';link.fetchPriority='high';
      if(file.endsWith('.avif'))link.type='image/avif';
      if(file===${JSON.stringify(MASK)})link.crossOrigin='anonymous';
      link.href='/resources/textures/'+file;
      document.head.append(link);
    }
  }
}`;
