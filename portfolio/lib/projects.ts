import { stripMarks } from '@/lib/markedText';
import type { ProjectSlug } from '@/lib/projectCatalog';

export type ProjectAccent = 'emerald' | 'amber' | 'violet' | 'sky' | 'blue' | 'indigo' | 'rose' | 'orange' | 'green';

export interface ProjectRecord {
  slug: ProjectSlug;
  name: string;
  /** Why anyone would open it, in a line or two; tiles show all of it. Same marks as `details`. */
  hook: string;
  /** `hook` as plain text, for the home carousel, metadata and the chat index. */
  summary: string;
  /** The story, with `**strong**`, `==highlight==` and `~~wavy~~` marks (lib/markedText.ts). Shown once the project is open. */
  details: string;
  /** Short kind badge on the card, e.g. "Voice Agent". */
  label: string;
  /** Main languages, underlined under the title. */
  lang: string;
  /** Highlighter and underline colour for the marks. */
  accent: ProjectAccent;
  demo?: string;
  link: string;
  linkLabel?: 'Source code' | 'Read the paper';
  /** The project's screenshot, shown as the still beside the video in the expanded note. */
  image: string;
  /** Placeholder for the card thumbnail (`getProjectThumbnail`); printed by scripts/build-project-thumbs.py. */
  blurDataURL: string;
  /** File stem under /resources/video; defaults to the slug, null for no preview. Rename on replacement: /resources is cached immutably. */
  video?: string | null;
  role: string;
  year: string;
  duration: string;
  highlights: string[];
  stack: string[];
}

const BLUR = {
  fluentUI: 'data:image/webp;base64,UklGRjYAAABXRUJQVlA4ICoAAACwAQCdASoIAAUAAsBMJYwCdAD0h/pcAP7th9FRvHGycLFUZGGfsCgAAAA=',
  courseEval: 'data:image/webp;base64,UklGRjgAAABXRUJQVlA4ICwAAADQAQCdASoIAAUAAsBMJYwCdAEfbIkj2AD+7atvlt9Ch2gU+i0jVIMeUgAAAA==',
  ivc: 'data:image/webp;base64,UklGRj4AAABXRUJQVlA4IDIAAACwAQCdASoIAAUAAsBMJQBOgB6DodsAAP7uHPkVy4uxTcx5ngeCbaoss3g5WKKJ+AAAAA==',
  portfolio: 'data:image/webp;base64,UklGRjQAAABXRUJQVlA4ICgAAADQAQCdASoIAAUAAsBMJZQCdAD0QV+MYAD+7epj5VKK+Txe+teYEsAA',
  recommender: 'data:image/webp;base64,UklGRjwAAABXRUJQVlA4IDAAAACwAQCdASoIAAUAAsBMJQBOgBt9aioAAP7oTHGHAJF8Yl4ABOEYWoLd7liVETdgYAA=',
  atomVault: 'data:image/webp;base64,UklGRjgAAABXRUJQVlA4ICwAAACwAQCdASoIAAUAAsBMJYwCdADdDAUAAP7t36Gl6uR5VEQPBVgXWT9HPWAAAA==',
  bloom: 'data:image/webp;base64,UklGRjYAAABXRUJQVlA4ICoAAADQAQCdASoIAAUAAsBMJYwCdAD0l+wNQAD+7YQJP6oVUmMFPZ7SILQDAAA=',
  cropio: 'data:image/webp;base64,UklGRjQAAABXRUJQVlA4ICgAAADQAQCdASoIAAUAAsBMJYwCdAD6Ef4sAAD+66Z29CiNosXEBWWmlvQA',
  jarvis: 'data:image/webp;base64,UklGRjgAAABXRUJQVlA4ICwAAADQAQCdASoIAAUAAsBMJYwCdADdQ0vUAAD+6p4+gcuDxylqmssrMkYZ+rwAAA==',
  invoke: 'data:image/webp;base64,UklGRjQAAABXRUJQVlA4ICgAAADQAQCdASoIAAUAAsBMJYwCdAD6FDDQQAD+7aurRc71JSHV+T9HPWAA',
  portSolace: 'data:image/webp;base64,UklGRjgAAABXRUJQVlA4ICwAAACQAQCdASoIAAUAAsBMJQBOgBiccAAA/scmWSbFPffQfdz8//pLpchdk7xAAA==',
} as const;

export const FEATURED_PROJECT_SLUGS = [
  'jarvis-voice-agent', 'personal-portfolio', 'invoke', 'cropio', 'port-solace', 'fluent-ui-android',
] as const satisfies readonly ProjectSlug[];

const RECORDS: Omit<ProjectRecord, 'summary'>[] = [
  {
    slug: 'jarvis-voice-agent',
    name: 'Jarvis',
    hook: 'Phone an AI dispatcher and haggle over a freight rate. ==It haggles back.==',
    details: 'A **voice agent** for a demo logistics app. While you talk it looks up loads, assigns carriers and submits quotes through **MCP tools**, and argues its corner on price. The call runs over one WebSocket and ~~stays up while you change pages~~.',
    label: 'Voice Agent',
    lang: 'JavaScript / Node.js',
    accent: 'emerald',
    demo: 'https://jarvis.whoisdhruv.com',
    link: 'https://github.com/Dhruv-Mishra/AudioControlledAgenticWebsite',
    image: '/resources/audioAgent.webp',
    blurDataURL: BLUR.jarvis,
    stack: ['Voice AI', 'MCP', 'RAG', 'Tool Calling', 'WebSockets', 'Node.js', 'AudioWorklet'],
    role: 'Full stack and voice AI',
    year: '2026',
    duration: 'Ongoing',
    highlights: [
      'Interrupt it mid-sentence, switch personas, and hear it through a phone-line filter',
      'Looks up loads and carriers with RAG before it answers',
    ],
  },
  {
    slug: 'personal-portfolio',
    name: 'This portfolio',
    hook: 'You\'re looking at it. Ask the **voice agent** to show you around, and ==interrupt it== whenever you like.',
    details: 'A hand-drawn sketchbook you can talk to. The **live voice agent** has ==25+ tools== to turn pages, open projects, fill in forms and run terminal commands, and it ~~stops when you cut in~~. There is a **RAG chatbot** too, and a terminal that knows more commands than it lists.',
    label: 'This Website',
    lang: 'Next.js / TypeScript',
    accent: 'amber',
    link: 'https://github.com/Dhruv-Mishra/portfolioWebsite',
    image: '/resources/PersonalPortfolio.webp',
    blurDataURL: BLUR.portfolio,
    stack: ['Next.js', 'React', 'TypeScript', 'Gemini Live', 'RAG', 'Docker', 'GitHub Actions'],
    role: 'Full stack and voice AI',
    year: '2025',
    duration: 'Ongoing',
    highlights: [
      'The chatbot answers from a curated fact base, with 5 models to pick from and one of them self-hosted',
      'GitHub Actions builds Docker images and ships them to Linux VMs behind Nginx and Cloudflare',
    ],
  },
  {
    slug: 'invoke',
    name: 'Invoke',
    hook: 'Say what you want built. **Copilot agents** go off and build it, ==several at once==.',
    details: 'A Windows **voice assistant that manages coding agents**. It answers small things itself and hands big ones to ==GitHub Copilot CLI agents==, each in ~~its own Git worktree~~ so they don\'t trip over each other. Speech, language model and voice all **run on your machine**.',
    label: 'Coding Agents',
    lang: 'Electron / Node.js / Python',
    accent: 'violet',
    link: 'https://github.com/Dhruv-Mishra/Invoke-Voice',
    image: '/resources/Invoke.webp',
    blurDataURL: BLUR.invoke,
    stack: ['Electron', 'Node.js', 'Python', 'llama.cpp', 'MCP', 'Copilot CLI'],
    role: 'AI agents and desktop',
    year: '2026',
    duration: 'Ongoing',
    highlights: [
      'Parakeet listens, llama.cpp thinks and Kokoro talks back, all locally',
      'Speculative decoding made generation 35% faster',
      'A benchmark harness picked a speech model with 57% fewer errors than Whisper Small at 5x the speed',
    ],
  },
  {
    slug: 'cropio',
    name: 'Cropio',
    hook: 'Drop in a photo. It works out ==where your head is== and hands back a few good headshots.',
    details: 'A **portrait cropper that keeps your photos in your browser**. ==YOLO11 pose estimation== finds the person and which way they face, suggests several crops, and leaves the last word to you. Saved sessions get AI descriptions, so you can ~~search them by what\'s in the picture~~.',
    label: 'AI Cropper',
    lang: 'Next.js / FastAPI',
    accent: 'sky',
    demo: 'https://cropio.whoisdhruv.com',
    link: 'https://github.com/Dhruv-Mishra/Cropio-ImageEditor',
    image: '/resources/Cropio.webp',
    blurDataURL: BLUR.cropio,
    stack: ['Next.js', 'TypeScript', 'FastAPI', 'YOLO11 Pose', 'IndexedDB', 'NVIDIA APIs'],
    role: 'Full stack and AI',
    year: '2026',
    duration: 'Ongoing',
    highlights: [
      'Falls back to plain geometry when pose detection has nothing to go on',
      'Drag, resize and aspect-ratio presets, with full-resolution exports made in the browser',
      'Search runs on embeddings kept in IndexedDB; no image is stored on a server',
    ],
  },
  {
    slug: 'port-solace',
    name: 'Port Solace',
    hook: 'Grab three friends and ==rob a voxel city== from a browser tab. Planes and jet skis included.',
    details: 'An **open-world voxel game** set in a harbour city where the lights never quite go out. Drive, fly, outrun the police, or pull a ==co-op heist== with friends over ~~peer-to-peer WebRTC~~. A custom three.js engine builds the city in Web Workers as you move, on desktop and phones.',
    label: 'Voxel Game',
    lang: 'JavaScript / three.js',
    accent: 'amber',
    demo: 'https://port-solace.vercel.app',
    link: 'https://github.com/Dhruv-Mishra/VoxelGame',
    image: '/resources/PortSolace.webp',
    blurDataURL: BLUR.portSolace,
    stack: ['JavaScript', 'three.js', 'WebGL', 'WebRTC', 'Web Workers', 'Cloudflare Workers', 'Web Audio'],
    role: 'Game dev and graphics',
    year: '2026',
    duration: 'Ongoing',
    highlights: [
      'Up to four players talk directly over WebRTC; a Cloudflare Worker only makes the introductions',
      'The land outside the city is four times its size, streamed in with dithered cross-fades',
      'Shaders compile before you play and per-frame code allocates nothing, so nothing hitches',
    ],
  },
  {
    slug: 'fluent-ui-android',
    name: 'Fluent UI Android',
    hook: 'The UI kit inside **Copilot, Teams and Outlook** on Android. I ran it for ==10 releases==.',
    details: 'Microsoft\'s open-source **Jetpack Compose** component library. As its ==primary maintainer== I shipped 10 releases to Copilot, Office, Outlook, OneDrive and Teams. If you use one of those on Android, ~~you may have tapped my work~~.',
    label: 'Android Lib',
    lang: 'Kotlin / Java',
    accent: 'blue',
    link: 'https://github.com/microsoft/fluentui-android',
    image: '/resources/FluentUI.webp',
    blurDataURL: BLUR.fluentUI,
    stack: ['Kotlin', 'Java', 'Android SDK', 'Jetpack Compose', 'XML', 'Gradle', 'Maven'],
    role: 'Android',
    year: '2024',
    duration: '6 months',
    highlights: [
      'Release owner for 10+ partner teams',
      'Owned the library\'s security compliance',
    ],
  },
  {
    slug: 'bloom-filter-research',
    name: 'Bloom filter research',
    hook: 'What if a Bloom filter ==stopped waiting for locks==? It gets **3x the throughput** and stays nearly as accurate.',
    details: 'Undergrad research at IIIT Delhi\'s **Distributed Computing Lab** under Prof. Bapi Chatterjee. My C++ counting Bloom filter relaxes synchronization instead of making threads queue. Under ~~high contention~~ it reaches ==3x the baseline throughput== with error rates close to the strict version.',
    label: 'Research Paper',
    lang: 'Research / C++',
    accent: 'indigo',
    link: 'https://repository.iiitd.edu.in/jspui/handle/123456789/1613',
    linkLabel: 'Read the paper',
    image: '/resources/BloomFilter.webp',
    blurDataURL: BLUR.bloom,
    stack: ['C++', 'Bloom Filters', 'Concurrency', 'Optimization', 'Data Structures'],
    role: 'Algorithms and systems',
    year: '2024',
    duration: '8 months',
    highlights: [
      'Published in the IIIT Delhi research repository',
      'Benchmarked against existing concurrent filters',
    ],
  },
  {
    slug: 'ivc-vital-checkup',
    name: 'IVC Vital Checkup',
    hook: 'Stand in front of a camera. It reads your ==pulse, height, weight and BMI== without touching you.',
    details: 'A **contactless health kiosk** that takes the first measurements itself. An ==OpenCV and MediaPipe== pipeline reads them ~~from a distance, in real time~~, so patients spend less time waiting to be seen.',
    label: 'Vitals Scan',
    lang: 'Python / OpenCV',
    accent: 'green',
    link: 'https://github.com/Dhruv-Mishra/Instant-Vital-Checkup-IVC',
    image: '/resources/InstantVitalCheckup.webp',
    blurDataURL: BLUR.ivc,
    stack: ['Python', 'OpenCV', 'Computer Vision', 'HealthTech', 'Real-time Processing'],
    role: 'Computer vision',
    year: '2023',
    duration: '4 months',
    highlights: ['One camera does all four measurements'],
  },
  {
    slug: 'hybrid-recommender',
    name: 'Hybrid Recommender',
    hook: 'Movie picks for people it ==has never met==. Three kinds of filtering cover each other\'s blind spots.',
    details: 'Most recommenders struggle until they know you. This one blends **collaborative**, ==content-based== and demographic filtering, so ~~brand-new users~~ get useful picks too, and it adjusts to each viewer\'s age and context.',
    label: 'Movie Night',
    lang: 'Python / ML',
    accent: 'rose',
    link: 'https://github.com/Dhruv-Mishra/Age-and-Context-Sensitive-Hybrid-Entertaintment-Recommender-System',
    image: '/resources/HybridRecommender.webp',
    blurDataURL: BLUR.recommender,
    stack: ['Python', 'Scikit-Learn', 'Pandas', 'SVD', 'TensorFlow'],
    role: 'Machine learning',
    year: '2023',
    duration: '3 months',
    highlights: ['Built around the cold-start problem: what to suggest before there is any history'],
  },
  {
    slug: 'course-evaluator',
    name: 'Course Evaluator',
    hook: 'Reads two syllabi and tells you if you\'re about to ==take the same course twice==.',
    details: 'Two universities, two course names, one syllabus. This Python tool compares them with ==fuzzy matching== and text similarity, then flags the modules that cover ~~the same material~~. You choose **how strict** it should be.',
    label: 'Overlap Detector',
    lang: 'Python',
    accent: 'orange',
    link: 'https://github.com/Dhruv-Mishra/Course-Similarity-Evaluator',
    image: '/resources/CourseEvaluator.webp',
    blurDataURL: BLUR.courseEval,
    stack: ['Python', 'Fuzzy Logic', 'NLP', 'Data Analysis', 'Algorithm Design'],
    role: 'Algorithms and ML',
    year: '2023',
    duration: '2 months',
    highlights: ['Started as an engineering project at IIIT Delhi under Prof. Dhruv Kumar'],
  },
  {
    slug: 'atomvault',
    name: 'AtomVault',
    hook: 'A bank database that ==won\'t lose your money halfway== through a transfer.',
    details: 'Either the whole transfer happens or none of it does. Every one is **ACID-compliant**, with ==rollback and recovery== when something breaks. Built with Java, JDBC and MySQL.',
    label: 'Bank Vault',
    lang: 'Java / MySQL',
    accent: 'green',
    link: 'https://github.com/Dhruv-Mishra/AtomVault',
    image: '/resources/AtomVault.webp',
    blurDataURL: BLUR.atomVault,
    stack: ['Java', 'MySQL', 'JDBC', 'OOP', 'ACID Compliance'],
    role: 'Full stack',
    year: '2022',
    duration: '2 months',
    highlights: ['Admins, tellers and customers each get only what their role allows'],
  },
];

export const PROJECTS: ProjectRecord[] = RECORDS.map((record) => ({ ...record, summary: stripMarks(record.hook) }));

const PROJECTS_BY_SLUG: Record<ProjectSlug, ProjectRecord> = Object.fromEntries(
  PROJECTS.map(project => [project.slug, project]),
) as Record<ProjectSlug, ProjectRecord>;

export function getProjectBySlug(slug: ProjectSlug): ProjectRecord {
  return PROJECTS_BY_SLUG[slug];
}

/** The last frame of the preview video (the finished page with its title), so cards match the clip they open. */
export function getProjectThumbnail(project: ProjectRecord): string {
  return project.video === null ? project.image : `/resources/video/${project.video ?? project.slug}.webp`;
}

/** AV1 first; browsers without an AV1 decoder (older Safari) fall back to H.264. */
export function getProjectVideoSources(project: ProjectRecord) {
  if (project.video === null) return null;
  const stem = `/resources/video/${project.video ?? project.slug}`;
  return [
    { src: `${stem}.av1.mp4`, type: 'video/mp4; codecs="av01.0.04M.08, opus"' },
    { src: `${stem}.mp4`, type: 'video/mp4' },
  ] as const;
}