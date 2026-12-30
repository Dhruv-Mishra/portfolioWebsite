import type { CSSProperties } from 'react';
import type { Metadata } from 'next';
import Link from '@/components/RouteLink';
import { notFound } from 'next/navigation';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import ArchOutput from '@/components/ArchOutput';
import ProjectActions from '@/components/projects/ProjectActions';
import ProjectCaseStudyMedia from '@/components/projects/ProjectCaseStudyMedia';
import { AskAiButton } from '@/components/ui/AskAiButton';
import { MarkedText } from '@/components/ui/MarkedText';
import { NoteTape } from '@/components/ui/NoteTape';
import { TAPE_CLIP_PATH } from '@/lib/constants';
import { loadLabNotes } from '@/lib/labNotes.server';
import { SITE } from '@/lib/links';
import { pageMetadata } from '@/lib/pageMetadata';
import { AUTHOR_LD, breadcrumbLd, graphLd } from '@/lib/structuredData';
import { isProjectSlug, PROJECT_SLUG_LIST, type ProjectSlug } from '@/lib/projectSlugs';
import { getProjectBySlug, PROJECTS, type ProjectRecord } from '@/lib/projects';
import '@/components/projects/projects.css';
import './case-study.css';

export const dynamic = 'force-static';
export const dynamicParams = false;

interface ProjectCaseStudyPageProps {
  params: Promise<{ slug: string }>;
}

const PAGE_STYLE = { '--tape-clip': TAPE_CLIP_PATH } as CSSProperties;

/** Search titles: the bare names ("Jarvis", "Invoke") say nothing to someone who has not met the project. */
const SEARCH_TITLES: Record<ProjectSlug, string> = {
  'jarvis-voice-agent': 'Jarvis: AI Voice Agent for Freight Dispatch',
  'personal-portfolio': 'This Portfolio: Next.js Site with a Live Voice Agent',
  invoke: 'Invoke: Voice-Controlled GitHub Copilot Agents',
  cropio: 'Cropio: AI Headshot Cropper with YOLO11 Pose',
  'port-solace': 'Port Solace: Co-op Voxel Game in the Browser',
  'fluent-ui-android': 'Fluent UI Android: Jetpack Compose Components',
  'bloom-filter-research': 'Relaxed Concurrent Bloom Filter Research in C++',
  'ivc-vital-checkup': 'IVC: Contactless Vital Signs with OpenCV',
  'hybrid-recommender': 'Hybrid Movie Recommender for Cold-Start Users',
  'course-evaluator': 'Course Evaluator: Syllabus Similarity in Python',
  atomvault: 'AtomVault: ACID Banking Database in Java and MySQL',
};

export function generateStaticParams(): Array<{ slug: ProjectSlug }> {
  return PROJECT_SLUG_LIST.map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: ProjectCaseStudyPageProps): Promise<Metadata> {
  const { slug } = await params;
  if (!isProjectSlug(slug)) return {};
  const project = getProjectBySlug(slug);
  return pageMetadata({
    title: `${SEARCH_TITLES[slug]} | ${SITE.name}`,
    description: `${project.summary} Case study by ${SITE.name}: ${project.stack.slice(0, 4).join(', ')}.`,
    socialDescription: project.summary,
    path: `/projects/${slug}`,
    image: {
      url: `/projects/${slug}/opengraph-image`,
      width: 1200,
      height: 630,
      alt: `${project.name}: ${project.summary}`,
    },
  });
}

function buildProjectJsonLd(project: ProjectRecord): string {
  const url = `${SITE.url}/projects/${project.slug}`;
  const breadcrumb = breadcrumbLd(['Projects', '/projects'], [project.name, `/projects/${project.slug}`]);
  if (project.slug === 'bloom-filter-research') {
    return graphLd(breadcrumb, {
      '@type': 'ScholarlyArticle',
      headline: project.name,
      description: project.summary,
      url,
      datePublished: project.year,
      author: AUTHOR_LD,
      sameAs: project.link,
      keywords: project.stack,
    });
  }
  return graphLd(breadcrumb, {
    '@type': 'SoftwareSourceCode',
    name: project.name,
    description: project.summary,
    url,
    codeRepository: project.link,
    programmingLanguage: project.lang,
    dateCreated: project.year,
    author: AUTHOR_LD,
    keywords: project.stack,
    ...(project.demo ? { mainEntityOfPage: project.demo } : {}),
  });
}

export default async function ProjectCaseStudyPage({ params }: ProjectCaseStudyPageProps) {
  const { slug } = await params;
  if (!isProjectSlug(slug)) notFound();

  const project = getProjectBySlug(slug);
  const index = PROJECTS.findIndex((entry) => entry.slug === slug);
  const prevProject = PROJECTS[(index - 1 + PROJECTS.length) % PROJECTS.length];
  const nextProject = PROJECTS[(index + 1) % PROJECTS.length];
  const relatedNotes = loadLabNotes().filter((note) => note.project === slug);
  const jsonLd = buildProjectJsonLd(project);
  const timeline = project.duration === 'Ongoing' ? `${project.year} to now` : `${project.year} (${project.duration})`;

  return (
    <div className="case-study-page" style={PAGE_STYLE}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />

      <nav aria-label="Breadcrumb" className="case-study-crumb">
        <Link href="/projects" className="case-study-back focus-ring font-hand" data-clickable>
          <ArrowLeft size={16} aria-hidden="true" />
          <span>All projects</span>
        </Link>
      </nav>

      <div className="case-study-sheet-wrap">
        <NoteTape className="project-sheet-tape" />
        <article
          className="case-study-sheet sheet-material"
          data-accent={project.accent}
          data-site-context="project-preview"
          data-site-project={project.slug}
        >
          <header className="case-study-header">
            <div className="case-study-header-row">
              <span className="project-card-label font-hand">{project.label}</span>
              <span className="font-code text-xs text-[var(--c-ink-muted)]">{timeline}</span>
            </div>
            <h1 className="case-study-title font-hand ink-heavy">{project.name}</h1>
            <p className="case-study-summary font-hand"><MarkedText text={project.hook} /></p>
            <p className="project-sheet-meta font-body">{project.role}. {project.lang}.</p>
            <ProjectActions project={project} />
          </header>

          <ProjectCaseStudyMedia project={project} />

          <section aria-labelledby="case-study-overview" className="case-study-section">
            <h2 id="case-study-overview" className="project-sheet-subtitle font-hand">Overview</h2>
            <p className="project-sheet-details font-body">
              <MarkedText text={project.details} />
            </p>
          </section>

          {project.highlights.length > 0 ? (
            <section aria-labelledby="case-study-highlights" className="case-study-section">
              <h2 id="case-study-highlights" className="project-sheet-subtitle font-hand">Key highlights</h2>
              <ul className="project-sheet-highlights font-body">
                {project.highlights.map((highlight) => (
                  <li key={highlight}>{highlight}</li>
                ))}
              </ul>
            </section>
          ) : null}

          <section aria-labelledby="case-study-stack" className="case-study-section">
            <h2 id="case-study-stack" className="project-sheet-subtitle font-hand">Built with</h2>
            <ul className="project-sheet-stack font-code" aria-label="Tech stack">
              {project.stack.map((tech) => (
                <li key={tech}>{tech}</li>
              ))}
            </ul>
          </section>

          {relatedNotes.length > 0 ? (
            <section aria-labelledby="case-study-notes" className="case-study-section">
              <h2 id="case-study-notes" className="project-sheet-subtitle font-hand">Engineering notes</h2>
              <ul className="project-sheet-highlights font-body">
                {relatedNotes.map((note) => (
                  <li key={note.slug}>
                    <Link href={`/notes/${note.slug}`} prefetch={false} className="case-study-note focus-ring">{note.title}</Link>
                    <span className="text-[var(--c-ink-muted)]"> ({note.readingTime})</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          {project.slug === 'personal-portfolio' ? (
            <section aria-labelledby="case-study-arch" className="case-study-section">
              <h2 id="case-study-arch" className="project-sheet-subtitle font-hand">How this site runs</h2>
              <ArchOutput variant="sheet" />
            </section>
          ) : null}

          <div className="case-study-section">
            <AskAiButton
              topic="projects"
              source="generic"
              focus={{ kind: 'project', id: project.slug }}
              chatPrompt={`Walk me through ${project.name}`}
              label={`Ask about ${project.name}`}
            />
          </div>
        </article>
      </div>

      <nav aria-label="More projects" className="case-study-pager">
        <Link
          href={`/projects/${prevProject.slug}`}
          prefetch={false}
          className="case-study-pager-link note-material focus-ring"
          data-clickable
        >
          <span className="case-study-pager-dir font-code">
            <ArrowLeft size={14} aria-hidden="true" />
            Previous project
          </span>
          <span className="case-study-pager-name font-hand ink-heavy">{prevProject.name}</span>
        </Link>

        <Link
          href={`/projects/${nextProject.slug}`}
          prefetch={false}
          className="case-study-pager-link case-study-pager-next note-material focus-ring"
          data-clickable
        >
          <span className="case-study-pager-dir font-code">
            Next project
            <ArrowRight size={14} aria-hidden="true" />
          </span>
          <span className="case-study-pager-name font-hand ink-heavy">{nextProject.name}</span>
        </Link>
      </nav>
    </div>
  );
}
