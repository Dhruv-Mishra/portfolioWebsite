/**
 * Shared theme-toggle action used by desktop ThemeToggle, mobile
 * MobileThemeButton, chat, voice tools, and terminal disco.
 *
 * Disco enter/exit goes through `runDiscoMode` so chunk prewarm and the
 * store flag stay in one place. Theme cycling still happens here;
 * DiscoFlagController owns dark-on-active. Disco exit does not touch
 * the underlying light/dark theme.
 */
import { setDiscoActiveImperative, unlockSticker } from '@/hooks/useStickers';
import { soundManager } from '@/lib/soundManager';

export interface ThemeToggleParams {
  /** True when disco is currently active (the button should exit disco instead of cycling themes). */
  discoActive: boolean;
  /** Whether the resolved theme currently evaluates to dark. */
  isDark: boolean;
  /** `next-themes` setTheme accepting the `'dark' | 'light'` union. */
  setTheme: (theme: 'dark' | 'light') => void;
}

export type ThemeSelection = 'system' | 'light' | 'dark';

export interface ThemeSelectionParams {
  discoActive: boolean;
  theme: ThemeSelection;
  setTheme: (theme: ThemeSelection) => void;
}

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => unknown;
};

function applyThemeWithTransition(apply: () => void): void {
  if (typeof document === 'undefined') {
    apply();
    return;
  }
  const doc = document as ViewTransitionDocument;
  const reducedMotion =
    doc.documentElement?.hasAttribute('data-reduced-motion') === true ||
    (typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  if (!reducedMotion && typeof doc.startViewTransition === 'function') {
    try {
      doc.startViewTransition(apply);
      return;
    } catch {
      /* fall back to direct application */
    }
  }
  apply();
}

/**
 * Shared disco enter/exit. On active in the browser, best-effort prewarm
 * DiscoMediaLayer then set the store flag. On inactive, just clear the flag.
 */
export function runDiscoMode(active: boolean): void {
  if (active && typeof window !== 'undefined') {
    void import('@/components/DiscoMediaLayer').catch(() => {
      /* DiscoFlagController retries lazily */
    });
  }
  setDiscoActiveImperative(active);
}

export function runThemeSelection({
  discoActive,
  theme,
  setTheme,
}: ThemeSelectionParams): void {
  if (discoActive) runDiscoMode(false);
  setTheme(theme);
}

/**
 * Retained as a harmless no-op for existing callers: theme cues are now instant
 * 0 KB procedural chords synthesized in Web Audio.
 */
export function prepareThemeSounds(): void {
  // No network warmup needed for procedural theme chords.
}

/**
 * Run the theme-toggle side effect with a subtle View Transition cross-fade
 * when supported and motion is not reduced.
 */
export function runThemeToggle({ discoActive, isDark, setTheme }: ThemeToggleParams): void {
  if (discoActive) {
    runDiscoMode(false);
    return;
  }
  const goingDark = !isDark;
  applyThemeWithTransition(() => setTheme(goingDark ? 'dark' : 'light'));
  unlockSticker('theme-flipper');
  soundManager.play(goingDark ? 'theme-dark' : 'theme-light');
}
