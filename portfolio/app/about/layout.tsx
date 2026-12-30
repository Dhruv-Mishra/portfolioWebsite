import { pageMetadata } from '@/lib/pageMetadata';

export const metadata = pageMetadata({
  title: 'Dhruv Mishra | Resume and Career: Microsoft, IIIT Delhi',
  description: 'Dhruv Mishra, software engineer at Microsoft since 2024 and IIIT Delhi graduate in CS and Applied Math. Career timeline, resume PDF, research and contact details.',
  path: '/about',
  markdown: '/about.md',
  socialDescription: 'Software engineer at Microsoft building production AI agents and Azure backend services.',
});

export default function AboutLayout({ children }: { children: React.ReactNode }) {
  return children;
}
