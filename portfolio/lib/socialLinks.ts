"use client";

import { BarChart2, FileText, Github, Linkedin, Mail, Trophy, type LucideIcon } from 'lucide-react';
import { unlockSticker } from '@/hooks/useStickers';
import { SOCIAL_COLORS } from '@/lib/designTokens';
import { PERSONAL_LINKS } from '@/lib/links';

export interface SocialEntry {
  name: string;
  icon: LucideIcon;
  url: string;
  color: string;
}

/** Everywhere else to find me, most wanted first. */
export const SOCIALS: readonly SocialEntry[] = [
  { name: 'LinkedIn', icon: Linkedin, url: PERSONAL_LINKS.linkedin, color: SOCIAL_COLORS.linkedin },
  { name: 'GitHub', icon: Github, url: PERSONAL_LINKS.github, color: SOCIAL_COLORS.github },
  { name: 'Email', icon: Mail, url: PERSONAL_LINKS.email, color: SOCIAL_COLORS.email },
  { name: 'Resume', icon: FileText, url: PERSONAL_LINKS.resume, color: SOCIAL_COLORS.resume },
  { name: 'Codeforces', icon: BarChart2, url: PERSONAL_LINKS.codeforces, color: SOCIAL_COLORS.codeforces },
  { name: 'Contests', icon: Trophy, url: PERSONAL_LINKS.cpHistory, color: SOCIAL_COLORS.cpHistory },
];

export function onSocialPress({ url }: SocialEntry) {
  if (url !== PERSONAL_LINKS.resume) unlockSticker('social-butterfly');
}
