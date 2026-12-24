import type { ExperienceEntryId } from '@/lib/experienceIds';

export type ExperienceTimelineCategory = 'work' | 'internship' | 'research' | 'education' | 'achievement';

export interface ExperienceTimelineEntry {
  id: ExperienceEntryId;
  category: ExperienceTimelineCategory;
  dateLabel: string;
  title: string;
  organization: string;
  location: string;
  /** Square mark under /public; entries without one get a doodle. */
  logo?: string;
  /** The line on the front of the photo. It and the stories take the marks of lib/markedText.ts. */
  impact: string;
  /** What is written on the back. */
  stories: readonly { title: string; text: string }[];
  tools: readonly string[];
}

export const experienceTimelineEntries: readonly ExperienceTimelineEntry[] = [
  {
    id: 'microsoft-current',
    category: 'work',
    dateLabel: 'Jun 2024 – now',
    title: 'Software Engineer, Microsoft',
    organization: 'Microsoft',
    location: 'Noida, India',
    logo: '/resources/logos/microsoft.svg',
    impact: 'I build the agents that look at an incident ==before a human has to==.',
    stories: [
      { title: 'Agents that take the first look', text: 'LLM agents triage the low and mid-severity incidents through MCP servers that read Kusto, service health and config, and hand over to a person when they are out of their depth. Replayed on resolved incidents, they cut manual triage by ==40%==.' },
      { title: 'A smaller Azure bill', text: 'A backend taking 7B+ requests a day found only 31% of what it needed in Redis. It finds 80% now, and with Cosmos DB, log retention and autoscaling retuned it costs ==$240K a year less== (15%), still inside its 99.99% availability target.' },
      { title: 'Locked PDFs from the browser', text: 'Office for the web can encrypt PDFs from Word, Excel and PowerPoint. A C++ encryption SDK runs in a sandbox and reaches Azure RMS through a C# proxy over IPC.' },
      { title: 'Half a second back', text: 'Custom baseline profiles took about ==500ms== off cold starts and file opens in Office for Android. Excel\'s loading shimmer went from 300ms to 3ms.' },
      { title: 'Looking after Fluent UI Android', text: 'Primary maintainer of Microsoft\'s open-source Jetpack Compose library: 10 releases for Copilot, Office, Outlook, OneDrive and Teams, and its security compliance.' },
    ],
    tools: ['C#', 'TypeScript', 'Python', 'C++', 'Kotlin', 'MCP', 'Kusto', 'Service Fabric', 'Redis', 'Cosmos DB', 'VM Scale Sets', 'Jetpack Compose'],
  },
  {
    id: 'growindigo',
    category: 'work',
    dateLabel: 'Feb – Jun 2024',
    title: 'ML Engineer, growIndigo',
    organization: 'growIndigo',
    location: 'Delhi, India',
    logo: '/resources/logos/growindigo.webp',
    impact: 'Taught a model to tell crops apart ==from space==.',
    stories: [
      { title: 'Which crop is that?', text: 'People used to sort satellite images of farmland by hand in Google Earth Engine. I replaced that with a Python pipeline on XGBoost and Random Forest, and accuracy went from 80% to ==93%==.' },
    ],
    tools: ['Python', 'XGBoost', 'Random Forest', 'Google Earth Engine', 'Scikit-Learn'],
  },
  {
    id: 'microsoft-intern',
    category: 'internship',
    dateLabel: 'May – Jul 2023',
    title: 'SWE Intern, Microsoft Loop',
    organization: 'Microsoft Loop',
    location: 'Noida, India',
    logo: '/resources/logos/microsoft-loop.svg',
    impact: 'Got Loop talking to Jira, Trello and GitHub. ==Every integration== shares that backend now.',
    stories: [
      { title: 'One backend for every connection', text: 'A TypeScript service that keeps Loop in step with what is connected in Jira, Trello and GitHub. Other integrations later moved onto it.' },
      { title: 'Into the Power Platform', text: 'Wired the GitHub and Azure DevOps REST APIs into the Power Platform Connector and took the module\'s test coverage past 60%.' },
    ],
    tools: ['TypeScript', 'REST APIs', 'GitHub APIs', 'Azure DevOps', 'Power Platform', 'Microsoft Loop'],
  },
  {
    id: 'dcll-research',
    category: 'research',
    dateLabel: '2023 – 2024',
    title: 'Undergrad Researcher, IIIT Delhi',
    organization: 'Distributed Computing Lab, IIIT Delhi',
    location: 'Delhi, India',
    logo: '/resources/logos/iiitd.webp',
    impact: 'Found out how fast a Bloom filter goes when nobody waits for a lock: ==3x==.',
    stories: [
      { title: 'Letting go of the lock', text: 'A lock-free counting Bloom filter in C++. Relaxed synchronization gives up a little strictness for ==3x== the baseline throughput.' },
      { title: 'Still nearly right', text: 'False positive and false negative rates stayed close to the strict version.' },
    ],
    tools: ['C++', 'Lock-free', 'Concurrency', 'Bloom Filters', 'Benchmarking'],
  },
  {
    id: 'competitive-programming',
    category: 'achievement',
    dateLabel: '2022 – now',
    title: 'Competitive programming',
    organization: 'Codeforces, CodeChef, Google, Microsoft',
    location: 'Online + on-site',
    impact: 'Puzzles against the clock. ==Codeforces Expert==, CodeChef 5-star.',
    stories: [
      { title: 'Ratings', text: 'Peaked at 1703 on Codeforces (Expert) and 2003 on CodeChef (5-star).' },
      { title: 'Against the world', text: '291st in Google Code Jam 2023 Round A and 353rd in Google Kick Start 2022 Round H.' },
      { title: 'Hackathons', text: 'Most Voted at Microsoft Hackathon 2026 with Shell Assistant, an incident-response agent, and Fundamental Category at the 2025 one with WXP ActionEase.' },
      { title: 'Passing it on', text: 'AI Champ on the Microsoft AI Productivity team. I ran workshops on multi-agent engineering and LLM automation.' },
    ],
    tools: ['Algorithms', 'Data Structures', 'C++', 'AI Agents', 'Teaching'],
  },
  {
    id: 'iiit-delhi-education',
    category: 'education',
    dateLabel: 'Dec 2020 – May 2024',
    title: 'B.Tech, IIIT Delhi',
    organization: 'IIIT Delhi',
    location: 'Delhi, India',
    logo: '/resources/logos/iiitd.webp',
    impact: 'CS and applied maths, with Honors and an ==8.96 CGPA==.',
    stories: [
      { title: 'Picking the next course', text: 'Built a course recommender in Python that scores how alike two courses are with NLP, under Prof. Dhruv Kumar.' },
      { title: 'What I studied', text: 'Machine learning, deep learning, LLMs, systems and applied maths.' },
    ],
    tools: ['Computer Science', 'Applied Mathematics', 'Machine Learning', 'Deep Learning', 'LLMs'],
  },
];
