/**
 * Tiny event bus for toggling the lazy-loaded site-wide chalk/pen doodle mode.
 * Kept minimal so eager bundles (`SiteDock`, `SocialSidebar`, `SketchbookLayout`,
 * terminal commands) ship zero canvas code until the visitor actually toggles it.
 */

export const TOGGLE_DOODLE_MODE_EVENT = 'portfolio:toggle-doodle-mode';

export function requestDoodleModeToggle(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(TOGGLE_DOODLE_MODE_EVENT));
}
