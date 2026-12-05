import { ImageResponse } from 'next/og';
import { isProjectSlug, PROJECT_SLUG_LIST, type ProjectSlug } from '@/lib/projectSlugs';
import { getProjectBySlug, PROJECTS, type ProjectAccent } from '@/lib/projects';

export const dynamic = 'force-static';
export const dynamicParams = false;
export const size = { width: 1200, height: 630 };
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
  const accent = ACCENT_HEX[project.accent];
  const stackPills = project.stack.slice(0, 4);

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#213a30',
          padding: '44px 56px',
          fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
        }}
      >
        <div
          style={{
            position: 'relative',
            width: '100%',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            backgroundColor: '#ebe7dc',
            borderRadius: '8px',
            padding: '46px 54px 40px',
            boxShadow: '0 22px 48px rgba(0, 0, 0, 0.36)',
            border: '2px solid rgba(31, 36, 33, 0.14)',
          }}
        >
          <div
            style={{
              position: 'absolute',
              top: '-16px',
              left: '440px',
              width: '200px',
              height: '36px',
              backgroundColor: 'rgba(194, 163, 120, 0.78)',
              borderRadius: '2px',
              transform: 'rotate(-1.5deg)',
            }}
          />

          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    padding: '6px 16px',
                    borderRadius: '999px',
                    backgroundColor: accent,
                    color: '#ffffff',
                    fontSize: '20px',
                    fontWeight: 700,
                  }}
                >
                  {project.label}
                </div>
                <div style={{ display: 'flex', fontSize: '22px', color: '#4c544f', fontWeight: 600 }}>
                  {project.year}
                </div>
              </div>
              <div style={{ display: 'flex', fontSize: '20px', color: '#5a625d', fontWeight: 600 }}>
                {project.lang}
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                fontSize: '66px',
                fontWeight: 800,
                color: '#1b201d',
                lineHeight: 1.08,
                letterSpacing: '-0.02em',
              }}
            >
              {project.name}
            </div>

            <div
              style={{
                display: 'flex',
                fontSize: '30px',
                color: '#38403b',
                lineHeight: 1.35,
                maxWidth: '920px',
              }}
            >
              {project.summary}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
              {stackPills.map((tech) => (
                <div
                  key={tech}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    padding: '8px 18px',
                    borderRadius: '999px',
                    border: '2px solid rgba(31, 36, 33, 0.24)',
                    backgroundColor: 'rgba(255, 255, 255, 0.55)',
                    color: '#252c28',
                    fontSize: '20px',
                    fontWeight: 600,
                  }}
                >
                  {tech}
                </div>
              ))}
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderTop: '2px dashed rgba(31, 36, 33, 0.2)',
                paddingTop: '18px',
                fontSize: '22px',
                color: '#4c544f',
                fontWeight: 600,
              }}
            >
              <div style={{ display: 'flex' }}>{`whoisdhruv.com/projects/${project.slug}`}</div>
              <div style={{ display: 'flex', color: '#1b201d', fontWeight: 700 }}>Dhruv Mishra</div>
            </div>
          </div>
        </div>
      </div>
    ),
    { ...size },
  );
}
