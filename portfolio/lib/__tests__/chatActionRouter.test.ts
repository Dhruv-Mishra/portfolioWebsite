import { describe, it, expect } from 'vitest';
import { resolveAcceptedOffer, resolveChatIntent, type ChatIntentResolution } from '@/lib/chatActionRouter';
import { PROJECT_ACTIONS } from '@/lib/projectCatalog';

type Expected =
  | { kind: 'null' }
  | { kind: 'action'; navigateTo?: string; themeAction?: string; feedbackAction?: boolean; voiceSessionAction?: boolean; projectSlug?: string; openUrlContains?: string; openUrlContainsAll?: string[] }
  | { kind: 'project-info'; projectSlug: string };

function check(input: string, expected: Expected) {
  const result = resolveChatIntent(input);
  if (expected.kind === 'null') {
    expect(result, `"${input}" should not trigger an action`).toBeNull();
    return;
  }

  expect(result, `"${input}" should resolve`).not.toBeNull();
  const r = result as ChatIntentResolution;

  if (expected.kind === 'project-info') {
    expect(r.kind, `"${input}" kind`).toBe('project-info');
    if (r.kind === 'project-info') {
      expect(r.projectSlug).toBe(expected.projectSlug);
    }
    return;
  }

  expect(r.kind, `"${input}" kind`).toBe('action');
  if (r.kind !== 'action') return;

  if (expected.navigateTo !== undefined) {
    expect(r.action.navigateTo, `"${input}" navigateTo`).toBe(expected.navigateTo);
  }
  if (expected.themeAction !== undefined) {
    expect(r.action.themeAction, `"${input}" themeAction`).toBe(expected.themeAction);
  }
  if (expected.feedbackAction !== undefined) {
    expect(r.action.feedbackAction, `"${input}" feedbackAction`).toBe(expected.feedbackAction);
  }
  if (expected.voiceSessionAction !== undefined) {
    expect(r.action.voiceSessionAction, `"${input}" voiceSessionAction`).toBe(expected.voiceSessionAction);
  }
  if (expected.projectSlug !== undefined) {
    expect(r.action.projectSlug, `"${input}" projectSlug`).toBe(expected.projectSlug);
  }
  if (expected.openUrlContains !== undefined) {
    const urls = r.action.openUrls ?? [];
    expect(
      urls.some(u => u.includes(expected.openUrlContains!)),
      `"${input}" openUrls should contain "${expected.openUrlContains}" (got ${JSON.stringify(urls)})`,
    ).toBe(true);
  }
  if (expected.openUrlContainsAll !== undefined) {
    const urls = r.action.openUrls ?? [];
    for (const expectedUrl of expected.openUrlContainsAll) {
      expect(
        urls.some(url => url.includes(expectedUrl)),
        `"${input}" openUrls should contain "${expectedUrl}" (got ${JSON.stringify(urls)})`,
      ).toBe(true);
    }
  }
}

describe('resolveChatIntent — exact action labels', () => {
  it('matches canonical labels verbatim', () => {
    check('Switch to dark mode', { kind: 'action', themeAction: 'dark' });
    check('Switch to light mode', { kind: 'action', themeAction: 'light' });
    check('Toggle the theme', { kind: 'action', themeAction: 'toggle' });
    check('Engage disco mode', { kind: 'action', themeAction: 'disco' });
    check('Exit disco mode', { kind: 'action', themeAction: 'disco-off' });
    check('Report a bug', { kind: 'action', feedbackAction: true });
    check('Show me your portfolio', { kind: 'action', navigateTo: '/projects' });
    check('Show me your experience timeline', { kind: 'action', navigateTo: '/about' });
    check('Open your GitHub profile', { kind: 'action', openUrlContains: 'github.com/Dhruv-Mishra' });
  });
});

describe('resolveChatIntent — unsupported launchers', () => {
  it('leaves removed quick-action requests unresolved', () => {
    check('show the command menu', { kind: 'null' });
    check('open quick actions', { kind: 'null' });
  });
});

describe('resolveChatIntent — voice session intents', () => {
  it('matches the action label and natural voice requests', () => {
    check('Start voice mode', { kind: 'action', voiceSessionAction: true });
    check('start voice mode', { kind: 'action', voiceSessionAction: true });
    check('talk to me by voice', { kind: 'null' });
    check("let's talk about rust", { kind: 'null' });
    check('talk to me later', { kind: 'null' });
    check('use voice chat in interviews', { kind: 'null' });
  });
});

describe('resolveChatIntent — theme intents', () => {
  it('matches natural theme phrasings', () => {
    check('switch to dark mode', { kind: 'action', themeAction: 'dark' });
    check('make it dark mode', { kind: 'action', themeAction: 'dark' });
    check('turn on dark mode', { kind: 'action', themeAction: 'dark' });
    check('change to light mode', { kind: 'action', themeAction: 'light' });
    check('dark mode please', { kind: 'action', themeAction: 'dark' });
    check('light mode please', { kind: 'action', themeAction: 'light' });
    check('flip to dark mode', { kind: 'action', themeAction: 'dark' });
    check('go dark', { kind: 'action', themeAction: 'dark' });
    check('toggle the theme', { kind: 'action', themeAction: 'toggle' });
    check('turn on disco mode', { kind: 'action', themeAction: 'disco' });
    check('turn disco mode on', { kind: 'action', themeAction: 'disco' });
    check('switch to disco mode', { kind: 'action', themeAction: 'disco' });
    check('engage disco', { kind: 'action', themeAction: 'disco' });
    check('turn disco mode off', { kind: 'action', themeAction: 'disco-off' });
    check('turn off disco mode', { kind: 'action', themeAction: 'disco-off' });
    check('exit disco', { kind: 'action', themeAction: 'disco-off' });
    check('stop the disco mode', { kind: 'action', themeAction: 'disco-off' });
    check('no more disco', { kind: 'action', themeAction: 'disco-off' });
  });

  it('matches bare targets, theme switches, and turning a mode off', () => {
    check('make it dark', { kind: 'action', themeAction: 'dark' });
    check('can you switch to dark?', { kind: 'action', themeAction: 'dark' });
    check('switch to light', { kind: 'action', themeAction: 'light' });
    check('can you change the theme to dark', { kind: 'action', themeAction: 'dark' });
    check('switch the theme', { kind: 'action', themeAction: 'toggle' });
    check('change theme', { kind: 'action', themeAction: 'toggle' });
    check('turn off dark mode', { kind: 'action', themeAction: 'light' });
    check('dark mode off', { kind: 'action', themeAction: 'light' });
    check('disable light mode', { kind: 'action', themeAction: 'dark' });
    check('switch to voice mode', { kind: 'action', voiceSessionAction: true });
  });

  it('does NOT trigger on casual mentions of dark/light', () => {
    check('how did you implement dark mode?', { kind: 'null' });
    check('do you have a dark mode?', { kind: 'null' });
    check('do you support light mode?', { kind: 'null' });
    check('Is dark mode the default?', { kind: 'null' });
    check('it is dark outside', { kind: 'null' });
    check('I love dark chocolate', { kind: 'null' });
    check('the lights are off', { kind: 'null' });
    check('make it a dark comedy', { kind: 'null' });
    check('turn on the kitchen lights', { kind: 'null' });
    check('a bright light appeared', { kind: 'null' });
    check('go light on the details', { kind: 'null' });
    check('tell me about disco mode', { kind: 'null' });
  });
});

describe('resolveChatIntent — navigation intents', () => {
  it('matches explicit route requests', () => {
    check('take me to the projects page', { kind: 'action', navigateTo: '/projects' });
    check('go to the about page', { kind: 'action', navigateTo: '/about' });
    check('open the experience timeline', { kind: 'action', navigateTo: '/about' });
    check('navigate to the resume page', { kind: 'action', navigateTo: '/about#resume' });
    check('bring me to the home page', { kind: 'action', navigateTo: '/' });
    check('open the home page', { kind: 'action', navigateTo: '/' });
    check('open the guestbook', { kind: 'action', navigateTo: '/guestbook' });
    check('go to stickers', { kind: 'action', navigateTo: '/stickers' });
    check('open settings', { kind: 'action', navigateTo: '/settings' });
    check('open engineering notes', { kind: 'action', navigateTo: '/notes' });
    check('go to notes', { kind: 'action', navigateTo: '/notes' });
    check('open chat', { kind: 'action', navigateTo: '/chat' });
  });

  it('matches short natural phrasings', () => {
    check('take me home', { kind: 'action', navigateTo: '/' });
    check('go home', { kind: 'action', navigateTo: '/' });
    check('back to home', { kind: 'action', navigateTo: '/' });
    check('projects page', { kind: 'action', navigateTo: '/projects' });
    check('about page', { kind: 'action', navigateTo: '/about' });
    check('resume page', { kind: 'action', navigateTo: '/about#resume' });
    check('open my cv', { kind: 'action', navigateTo: '/about#resume' });
    check('Open your resume', { kind: 'action', navigateTo: '/about#resume' });
  });

  it('does NOT trigger on unrelated phrasing', () => {
    check('take me to dinner', { kind: 'null' });
    check('take me to the moon', { kind: 'null' });
    check('I want to go to bed', { kind: 'null' });
    check('go to hell', { kind: 'null' });
    check('I was thinking about home cooking', { kind: 'null' });
    check('homework is due', { kind: 'null' });
    check('tell me about your experience timeline', { kind: 'null' });
  });
});

describe('resolveChatIntent — link intents', () => {
  it('opens explicit links with natural phrasing', () => {
    check('open your github', { kind: 'action', openUrlContains: 'github.com/Dhruv-Mishra' });
    check('pull up your linkedin', { kind: 'action', openUrlContains: 'linkedin.com' });
    check('show me your codeforces', { kind: 'action', openUrlContains: 'codeforces.com' });
    check("what's your github?", { kind: 'action', openUrlContains: 'github.com/Dhruv-Mishra' });
    check('How do I email you? Just open it.', { kind: 'action', openUrlContains: 'mailto:' });
    check('can I see your linkedin', { kind: 'action', openUrlContains: 'linkedin.com' });
    check('show me your resume pdf', { kind: 'action', openUrlContains: 'resume.pdf' });
  });

  it('does NOT trigger on incidental mentions', () => {
    check('I have a github account somewhere', { kind: 'null' });
    check("what's your peak Codeforces rating?", { kind: 'null' });
    check('My friend wrote "open your github" in a message.', { kind: 'null' });
    check('linkedin is annoying', { kind: 'null' });
    check('never open that link', { kind: 'null' });
  });
});

describe('resolveChatIntent — feedback intents', () => {
  it('triggers on clear feedback phrasing', () => {
    check('report a bug', { kind: 'action', feedbackAction: true });
    check('leave feedback', { kind: 'action', feedbackAction: true });
    check('I want to report an issue', { kind: 'action', feedbackAction: true });
    check('send feedback', { kind: 'action', feedbackAction: true });
  });

  it('does NOT trigger on ambiguous "bug" mentions', () => {
    check('open bug spray', { kind: 'null' });
    check('I hate to bug you', { kind: 'null' });
    check('there is a bug in my salad', { kind: 'null' });
    check('I will report the weather', { kind: 'null' });
  });
});

describe('resolveChatIntent — project action intents', () => {
  it('opens projects on explicit action phrasing', () => {
    check('show me cropio', { kind: 'action', projectSlug: 'cropio' });
    check('open cropio', { kind: 'action', projectSlug: 'cropio' });
    check('pull up fluent ui', { kind: 'action', projectSlug: 'fluent-ui-android' });
    check('open atomvault', { kind: 'action', projectSlug: 'atomvault' });
    check('show me invoke', { kind: 'action', projectSlug: 'invoke' });
    check('open port solace', { kind: 'action', projectSlug: 'port-solace' });
  });

  it('opens project repos when repo/github keyword present', () => {
    check('open the cropio repo', { kind: 'action', openUrlContains: 'Cropio-ImageEditor' });
    check('show me the fluent ui github', { kind: 'action', openUrlContains: 'fluentui-android' });
    check('pull up the atomvault source', { kind: 'action', openUrlContains: 'AtomVault' });
    check('open the invoke repo', { kind: 'action', openUrlContains: 'Invoke-Voice' });
    check('open the port solace repo', { kind: 'action', openUrlContains: 'VoxelGame' });
  });

  it.each([
    'How does the voice agent handle interruptions?',
    'Why did you build Jarvis?',
    'How does Cropio find the face in a photo?',
    'What does Invoke do differently from Copilot CLI?',
  ])('leaves a specific question about a project to the model: %s', (question) => {
    expect(resolveChatIntent(question)).toBeNull();
  });

  it('answers an overview with a few whole sentences, not the full project record', () => {
    for (const { slug } of PROJECT_ACTIONS) {
      const resolution = resolveChatIntent(`tell me about ${slug.replaceAll('-', ' ')}`);
      if (resolution?.kind !== 'project-info') continue;
      expect(resolution.reply.length, slug).toBeLessThanOrEqual(560);
      expect(resolution.reply, slug).toMatch(/(?<!Prof|Dr)[.!?)]$/);
      expect(resolution.reply, slug).not.toMatch(/\b(?:Repo|Year|Stack):/);
    }
  });

  it('returns project-info for explanation requests', () => {
    check('tell me about cropio', { kind: 'project-info', projectSlug: 'cropio' });
    check('tell me about invoke', { kind: 'project-info', projectSlug: 'invoke' });
    check('tell me about port solace', { kind: 'project-info', projectSlug: 'port-solace' });
    check('what is course evaluator', { kind: 'project-info', projectSlug: 'course-evaluator' });
    check('explain the bloom filter research', { kind: 'project-info', projectSlug: 'bloom-filter-research' });
    check('What is the Cropio project?', { kind: 'project-info', projectSlug: 'cropio' });
  });
});

describe('resolveChatIntent — negation', () => {
  it.each([
    "don't switch to dark mode", 'do not open my github', "I can't open github right now",
    "I won't report a bug", "shouldn't go to the projects page", 'rather not switch to dark mode',
    'never open that link', 'Don’t open Settings', 'Don‘t open Settings', 'I can’t open github right now',
    'I won’t report a bug', 'shouldn’t go to the projects page',
  ])('returns null for a negated request: %s', (input) => {
    check(input, { kind: 'null' });
  });
});

describe('resolveChatIntent — chained actions', () => {
  it('merges up to three compatible actions and inherits later short-clause verbs', () => {
    check('open github and linkedin', {
      kind: 'action',
      openUrlContainsAll: ['github.com/Dhruv-Mishra', 'linkedin.com'],
    });
    check('open github, linkedin', {
      kind: 'action',
      openUrlContainsAll: ['github.com/Dhruv-Mishra', 'linkedin.com'],
    });
    check('open github, then linkedin and switch to dark mode', {
      kind: 'action',
      themeAction: 'dark',
      openUrlContainsAll: ['github.com/Dhruv-Mishra', 'linkedin.com'],
    });
    check('open the guestbook and github', {
      kind: 'action',
      navigateTo: '/guestbook',
      openUrlContains: 'github.com/Dhruv-Mishra',
    });
    check('start voice mode and switch to dark mode', {
      kind: 'action',
      voiceSessionAction: true,
      themeAction: 'dark',
    });
  });

  it('rejects chains that are unsafe, conflicting, or exceed limits', () => {
    check('open guestbook and settings', { kind: 'null' });
    check('switch to dark mode and light mode', { kind: 'null' });
    check('open cropio and atomvault', { kind: 'null' });
    check('open github and linkedin and codeforces', { kind: 'null' });
    check('open github and settings and switch to dark mode and report a bug', { kind: 'null' });
    check('open guestbook and start voice mode', { kind: 'null' });
    check('open guestbook and report a bug', { kind: 'null' });
    check('start voice mode and report a bug', { kind: 'null' });
    check('open cropio and report a bug', { kind: 'null' });
    check('open github and do not open linkedin', { kind: 'null' });
    check('open github and tell me about cropio', { kind: 'null' });
    check('What is Cropio? Open the project too.', { kind: 'null' });
    check('open github and the moon', { kind: 'null' });
  });
});

describe('resolveChatIntent — chitchat', () => {
  it('returns null for plain conversation', () => {
    check('hi', { kind: 'null' });
    check('hello there', { kind: 'null' });
    check('thanks', { kind: 'null' });
    check('that is cool', { kind: 'null' });
    check('what do you think about rust', { kind: 'null' });
    check('', { kind: 'null' });
  });
});

describe('resolveChatIntent — typo tolerance', () => {
  it('matches project names with small typos', () => {
    check('show me cropi', { kind: 'action', projectSlug: 'cropio' });
    check('open atomvalt', { kind: 'action', projectSlug: 'atomvault' });
  });
});

describe('resolveAcceptedOffer', () => {
  it('runs the action offered in the last sentence of the previous reply', () => {
    expect(resolveAcceptedOffer('yes please', 'Cropio crops portraits with YOLO. Want me to pull up Cropio?'))
      .toMatchObject({ kind: 'action', action: { projectSlug: 'cropio' } });
    expect(resolveAcceptedOffer('Sure, go ahead!', 'Want me to switch you to dark mode?'))
      .toMatchObject({ kind: 'action', action: { themeAction: 'dark' } });
  });

  it.each([
    'You can open Settings from the menu.',
    'Open Settings from the menu.',
    'Want me to pull up Cropio? You can open Settings from the menu.',
  ])('does not treat advice as an action offer: %s', (reply) => {
    expect(resolveAcceptedOffer('ok', reply)).toBeNull();
  });

  it('ignores replies that are not a bare yes, or offers that are not actions', () => {
    expect(resolveAcceptedOffer('yes but tell me more first', 'Want me to pull up Cropio?')).toBeNull();
    expect(resolveAcceptedOffer('yes', 'Want me to pull up Cropio? Or ask me anything.')).toBeNull();
    expect(resolveAcceptedOffer('yes', 'How about you?')).toBeNull();
  });
});
