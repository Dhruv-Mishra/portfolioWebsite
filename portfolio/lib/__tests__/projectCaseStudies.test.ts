import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import TestRenderer, { act } from 'react-test-renderer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/image', () => ({
  default: (props: React.ImgHTMLAttributes<HTMLImageElement>) => React.createElement('img', props),
}));
vi.mock('@/hooks/useEffectiveReducedMotion', () => ({
  useEffectiveReducedMotion: () => true,
}));
vi.mock('@/hooks/useStickers', () => ({
  unlockSticker: vi.fn(),
  useMasterVolume: () => 0.5,
  useSoundsMuted: () => false,
}));
vi.mock('@/lib/haptics', () => ({
  useAppHaptics: () => ({
    externalLink: vi.fn(),
    selection: vi.fn(),
    tap: vi.fn(),
  }),
}));

import ProjectCaseStudyPage, { generateMetadata, generateStaticParams } from '@/app/projects/[slug]/page';
import { generateStaticParams as generateOgStaticParams } from '@/app/projects/[slug]/opengraph-image';
import ProjectCaseStudyMedia from '@/components/projects/ProjectCaseStudyMedia';
import { OG_IMAGE, pageMetadata } from '@/lib/pageMetadata';
import { PROJECTS, getProjectVideoSources } from '@/lib/projects';
import { PROJECT_SLUG_LIST } from '@/lib/projectSlugs';
import { requestProjectVideoControl } from '@/lib/siteActionEvents';
import {
  buildVoiceClientStateParagraph,
  parseVoiceClientSnapshot,
  topicFromPath,
} from '@/lib/voiceClientSnapshot';
import { buildVoiceCurrentPageContext } from '@/lib/voiceCurrentContext';

describe('project case studies', () => {
  it('generates static params for every project slug', () => {
    const expected = PROJECT_SLUG_LIST.map((slug) => ({ slug }));
    expect(generateStaticParams()).toEqual(expected);
    expect(generateOgStaticParams()).toEqual(expected);
    expect(PROJECT_SLUG_LIST).toHaveLength(11);
  });

  it('builds case-study metadata with per-project OpenGraph image', async () => {
    const metadata = await generateMetadata({
      params: Promise.resolve({ slug: 'jarvis-voice-agent' }),
    });
    expect(metadata.alternates?.canonical).toBe('/projects/jarvis-voice-agent');
    expect(metadata.openGraph?.images).toEqual([
      {
        url: '/projects/jarvis-voice-agent/opengraph-image',
        width: 1200,
        height: 630,
        alt: expect.stringContaining('Jarvis'),
      },
    ]);
    expect(metadata.twitter?.images).toEqual(['/projects/jarvis-voice-agent/opengraph-image']);
  });
});

describe('case-study page links', () => {
  const render = async (slug: string) => renderToStaticMarkup(await ProjectCaseStudyPage({ params: Promise.resolve({ slug }) }));

  it('links the engineering notes written about a project, and only those', async () => {
    const portfolio = await render('personal-portfolio');
    expect(portfolio).toContain('href="/notes/voice-agent-barge-in"');
    expect(portfolio).toContain('href="/notes/sub-400ms-portfolio-on-1gb-vms"');
    expect(portfolio).not.toContain('href="/notes/azure-backend-cost-and-latency"');
    expect(await render('cropio')).not.toContain('Engineering notes');
  });

  it('puts the live demo ahead of the preview media', async () => {
    const html = await render('jarvis-voice-agent');
    const demo = html.indexOf('href="https://jarvis.whoisdhruv.com"');
    expect(demo).toBeGreaterThan(-1);
    expect(demo).toBeLessThan(html.indexOf('<video'));
  });
});

describe('pageMetadata image override', () => {
  it('defaults to OG_IMAGE when image is omitted', () => {
    const metadata = pageMetadata({
      title: 'Projects | Dhruv Mishra',
      description: 'Project list',
      path: '/projects',
    });
    expect(metadata.openGraph?.images).toEqual([OG_IMAGE]);
    expect(metadata.twitter?.images).toEqual([OG_IMAGE.url]);
  });

  it('applies a custom image override when provided', () => {
    const customImage = {
      url: '/projects/invoke/opengraph-image',
      width: 1200,
      height: 630,
      alt: 'Invoke preview',
    };
    const metadata = pageMetadata({
      title: 'Invoke | Projects | Dhruv Mishra',
      description: 'Voice-controlled coding agents',
      path: '/projects/invoke',
      image: customImage,
    });
    expect(metadata.openGraph?.images).toEqual([customImage]);
    expect(metadata.twitter?.images).toEqual([customImage.url]);
  });
});

describe('voice context for /projects/[slug]', () => {
  it.each([
    {
      label: 'query-param modal route',
      location: { pathname: '/projects', search: '?project=jarvis-voice-agent' },
    },
    {
      label: 'static case-study route',
      location: { pathname: '/projects/jarvis-voice-agent', search: '' },
    },
    {
      label: 'static case-study route with trailing slash',
      location: { pathname: '/projects/jarvis-voice-agent/', search: '' },
    },
  ])('extracts openProject for $label', ({ location }) => {
    const context = buildVoiceCurrentPageContext({
      location,
      disco: false,
      muted: false,
      volume: 50,
    });
    expect(context).toEqual({
      route: '/projects',
      topic: 'projects',
      disco: false,
      muted: false,
      volume: 50,
      openProject: 'jarvis-voice-agent',
    });
  });

  it('ignores invalid project slugs in /projects/[slug] and /projects?project=...', () => {
    expect(buildVoiceCurrentPageContext({
      location: { pathname: '/projects/not-a-real-project', search: '' },
      disco: false,
      muted: false,
      volume: 50,
    })).toEqual({
      topic: 'generic',
      disco: false,
      muted: false,
      volume: 50,
    });

    expect(buildVoiceCurrentPageContext({
      location: { pathname: '/projects', search: '?project=not-a-real-project' },
      disco: false,
      muted: false,
      volume: 50,
    })).toEqual({
      route: '/projects',
      topic: 'projects',
      disco: false,
      muted: false,
      volume: 50,
    });
  });

  it('maps /projects/[slug] to projects topic and includes openProject in client snapshot paragraph', () => {
    expect(topicFromPath('/projects/jarvis-voice-agent')).toBe('projects');
    expect(topicFromPath('/projects/not-a-real-project')).toBe('generic');

    const snapshot = parseVoiceClientSnapshot({ route: '/projects/jarvis-voice-agent' });
    expect(snapshot).toEqual({
      route: '/projects',
      openProject: 'jarvis-voice-agent',
    });
    expect(buildVoiceClientStateParagraph(snapshot!)).toContain('open project jarvis-voice-agent');
  });
});

describe('ProjectCaseStudyMedia control_project_video from image view', () => {
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('window', new EventTarget());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('plays the video immediately when control_project_video play fires from still screenshot view', async () => {
    const projectWithVideo = PROJECTS.find((p) => getProjectVideoSources(p) !== null);
    expect(projectWithVideo).toBeDefined();

    const playMock = vi.fn().mockResolvedValue(undefined);
    const pauseMock = vi.fn();
    let renderer!: TestRenderer.ReactTestRenderer;

    await act(async () => {
      renderer = TestRenderer.create(
        React.createElement(ProjectCaseStudyMedia, { project: projectWithVideo! }),
        {
          createNodeMock: (element) => {
            if (element.type === 'video') {
              return {
                play: playMock,
                pause: pauseMock,
                paused: true,
                muted: true,
                volume: 0.5,
              };
            }
            return null;
          },
        },
      );
    });

    // Switch to still screenshot view
    const imageToggle = renderer.root.findAllByType('button').find((b) =>
      b.children.some((c) => typeof c === 'string' && c.includes('Still screenshot')),
    );
    expect(imageToggle).toBeDefined();
    await act(async () => {
      imageToggle!.props.onClick();
    });
    expect(imageToggle!.props['aria-pressed']).toBe(true);
    expect(pauseMock).toHaveBeenCalled();

    // Dispatch voice control_project_video play event while in image view
    let action!: ReturnType<typeof requestProjectVideoControl>;
    await act(async () => {
      action = requestProjectVideoControl('play');
    });

    expect(action.handled).toBe(true);
    const result = await action.result;
    expect(playMock).toHaveBeenCalled();
    expect(result).toMatchObject({ ok: true });

    const videoToggle = renderer.root.findAllByType('button').find((b) =>
      b.children.some((c) => typeof c === 'string' && c.includes('Preview video')),
    );
    expect(videoToggle!.props['aria-pressed']).toBe(true);

    await act(async () => renderer.unmount());
  });
});
