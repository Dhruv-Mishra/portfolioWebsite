import FeaturedCarousel, { type FeaturedSlide } from '@/components/home/FeaturedCarousel';
import SectionHead from '@/components/home/SectionHead';
import { FEATURED_PROJECT_SLUGS, PROJECTS, getProjectBySlug, getProjectThumbnail } from '@/lib/projects';

// Plain serializable slide data: no JSX descriptions or icons cross into the client bundle.
const SLIDES: readonly FeaturedSlide[] = FEATURED_PROJECT_SLUGS.map((slug) => {
  const project = getProjectBySlug(slug);
  return {
    slug,
    name: project.name,
    summary: project.summary,
    stack: project.stack.slice(0, 3).join(', '),
    year: project.year,
    image: getProjectThumbnail(project),
    blurDataURL: project.blurDataURL,
  };
});

export default function FeaturedProjects({ className }: { className?: string }) {
  return (
    <section aria-labelledby="featured-heading" className={className}>
      <SectionHead id="featured-heading" title="Featured projects" href="/projects" link={`See all ${PROJECTS.length}`} />
      {/* The slideshow is a stack of pages under the clip of a hardboard clipboard (home.css). */}
      <div className="clipboard">
        <span aria-hidden="true" className="clipboard-clip" />
        <FeaturedCarousel slides={SLIDES} />
      </div>
    </section>
  );
}
