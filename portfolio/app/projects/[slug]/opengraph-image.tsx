import { OG_CARD_SIZE, renderOgCard } from '@/lib/ogCard';
import { isProjectSlug, PROJECT_SLUG_LIST, type ProjectSlug } from '@/lib/projectSlugs';
import { getProjectBySlug, PROJECTS, type ProjectAccent } from '@/lib/projects';

export const dynamic = 'force-static';
export const dynamicParams = false;
export const size = OG_CARD_SIZE;
export const contentType = 'image/png';
export const alt = 'Project case study card';

const ACCENT_HEX: Record<ProjectAccent, string> = {
  emerald: '#10b981',
  amber: '#d97706',
  violet: '#7c3aed',
  sky: '#0284c7',
  blue: '#2563eb',
  indigo: '#4f46e5',
  rose: '#e11d48',
  orange: '#ea580c',
  green: '#16a34a',
};

export function generateStaticParams(): Array<{ slug: ProjectSlug }> {
  return PROJECT_SLUG_LIST.map((slug) => ({ slug }));
}

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const project = isProjectSlug(slug) ? getProjectBySlug(slug) : PROJECTS[0];

  return renderOgCard({
    badge: project.label,
    accent: ACCENT_HEX[project.accent],
    date: project.year,
    aside: project.lang,
    title: project.name,
    summary: project.summary,
    pills: project.stack.slice(0, 4),
    path: `/projects/${project.slug}`,
  });
}
