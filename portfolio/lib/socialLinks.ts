"use client";

import { BarChart2, FileText, Github, Linkedin, Mail, Trophy, type LucideIcon } from 'lucide-react';
import { unlockSticker } from '@/hooks/useStickers';
import { PERSONAL_LINKS } from '@/lib/links';

export interface SocialEntry {
  name: string;
  icon: LucideIcon;
  url: string;
}

/** Everywhere else to find me, most wanted first. */
export const SOCIALS: readonly SocialEntry[] = [
  { name: 'LinkedIn', icon: Linkedin, url: PERSONAL_LINKS.linkedin },
  { name: 'GitHub', icon: Github, url: PERSONAL_LINKS.github },
  { name: 'Email', icon: Mail, url: PERSONAL_LINKS.email },
  { name: 'Resume', icon: FileText, url: PERSONAL_LINKS.resume },
  { name: 'Codeforces', icon: BarChart2, url: PERSONAL_LINKS.codeforces },
  { name: 'Contests', icon: Trophy, url: PERSONAL_LINKS.cpHistory },
];

export function onSocialPress({ url }: SocialEntry) {
  if (url !== PERSONAL_LINKS.resume) unlockSticker('social-butterfly');
}
