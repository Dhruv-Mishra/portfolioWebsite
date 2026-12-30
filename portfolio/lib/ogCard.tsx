import { ImageResponse } from 'next/og';
import { SITE } from '@/lib/links';

export const OG_CARD_SIZE = { width: 1200, height: 630 };

interface OgCard {
  badge: string;
  accent: string;
  date: string;
  aside: string;
  title: string;
  summary: string;
  pills: readonly string[];
  path: `/${string}`;
}

/** The taped paper card that link previews of case studies and engineering notes show. */
export function renderOgCard({ badge, accent, date, aside, title, summary, pills, path }: OgCard) {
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
                  {badge}
                </div>
                <div style={{ display: 'flex', fontSize: '22px', color: '#4c544f', fontWeight: 600 }}>
                  {date}
                </div>
              </div>
              <div style={{ display: 'flex', fontSize: '20px', color: '#5a625d', fontWeight: 600 }}>
                {aside}
              </div>
            </div>

            <div
              style={{
                display: 'flex',
                fontSize: title.length > 40 ? '52px' : '66px',
                fontWeight: 800,
                color: '#1b201d',
                lineHeight: 1.08,
                letterSpacing: '-0.02em',
              }}
            >
              {title}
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
              {summary}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px' }}>
              {pills.map((pill) => (
                <div
                  key={pill}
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
                  {pill}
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
              <div style={{ display: 'flex' }}>{`${new URL(SITE.url).host}${path}`}</div>
              <div style={{ display: 'flex', color: '#1b201d', fontWeight: 700 }}>{SITE.name}</div>
            </div>
          </div>
        </div>
      </div>
    ),
    OG_CARD_SIZE,
  );
}
