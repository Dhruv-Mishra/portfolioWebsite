export const EXPERIENCE_ENTRY_IDS = [
  'microsoft-current',
  'growindigo',
  'microsoft-intern',
  'dcll-research',
  'competitive-programming',
  'iiit-delhi-education',
] as const;

export type ExperienceEntryId = (typeof EXPERIENCE_ENTRY_IDS)[number];

export const EXPERIENCE_ENTRY_ID_SET: ReadonlySet<string> = new Set<string>(EXPERIENCE_ENTRY_IDS);
