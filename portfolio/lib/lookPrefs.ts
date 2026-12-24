/**
 * Look-and-feel choices. Each one is stored with the site prefs and mirrored to `<html data-*>` (by the pre-paint
 * boot script and AdminPrefsController), so CSS switches surfaces and decorations without a re-render
 * or a flash. The first option of each list is the default.
 */
export const LOOK_OPTIONS = {
  /** Light-theme page: primed painting canvas, real drawing paper, or flat graph paper. */
  surface: ['canvas', 'paper', 'graph'],
  /** Dark-theme page: green school chalkboard, black slate chalkboard, or the flat dark sheet. */
  chalkboard: ['green', 'black', 'slate'],
  decorations: ['lots', 'some', 'none'],
  /** How strongly notes, cards and props are outlined and shaded (the --cel-* tokens). */
  ink: ['soft', 'bold', 'none'],
} as const;

export type LookKey = keyof typeof LOOK_OPTIONS;
export type LookPrefs = { -readonly [K in LookKey]: (typeof LOOK_OPTIONS)[K][number] };

/** `dataset` keys on <html>; CSS reads them as `html[data-<attr>="value"]`. */
export const LOOK_ATTRS: Record<LookKey, string> = {
  surface: 'surface',
  chalkboard: 'chalkboard',
  decorations: 'decor',
  ink: 'ink',
};

export const LOOK_KEYS = Object.keys(LOOK_OPTIONS) as LookKey[];

export function isLookKey(key: string): key is LookKey {
  return Object.hasOwn(LOOK_OPTIONS, key);
}

export function isLookValue<K extends LookKey>(key: K, value: unknown): value is LookPrefs[K] {
  return (LOOK_OPTIONS[key] as readonly unknown[]).includes(value);
}

export function parseLookPrefs(record: Record<string, unknown>): LookPrefs {
  const look = {} as Record<LookKey, string>;
  for (const key of LOOK_KEYS) {
    const value = record[key];
    look[key] = isLookValue(key, value) ? value : LOOK_OPTIONS[key][0];
  }
  return look as LookPrefs;
}

export function applyLookToDataset(dataset: DOMStringMap, look: LookPrefs): void {
  for (const key of LOOK_KEYS) dataset[LOOK_ATTRS[key]] = look[key];
}
