"use client";

import { BarChart2, Github, Linkedin, Mail, type LucideIcon } from 'lucide-react';
import { unlockSticker } from '@/hooks/useStickers';
import { SOCIAL_COLORS } from '@/lib/designTokens';
import { PERSONAL_LINKS } from '@/lib/links';

export interface SocialEntry {
  name: string;
  icon: LucideIcon;
  url: string;
  color: string;
}

export const SOCIALS: readonly SocialEntry[] = [
  { name: 'GitHub', icon: Github, url: PERSONAL_LINKS.github, color: SOCIAL_COLORS.github },
  { name: 'LinkedIn', icon: Linkedin, url: PERSONAL_LINKS.linkedin, color: SOCIAL_COLORS.linkedin },
  { name: 'Email', icon: Mail, url: PERSONAL_LINKS.email, color: SOCIAL_COLORS.email },
  { name: 'Codeforces', icon: BarChart2, url: PERSONAL_LINKS.codeforces, color: SOCIAL_COLORS.codeforces },
];

export function onSocialPress(onPress: () => void) {
  onPress();
  unlockSticker('social-butterfly');
}
