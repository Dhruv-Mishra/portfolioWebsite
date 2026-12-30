// lib/links.ts — Single source of truth for all personal/project links

/** Personal social and contact links */
export const PERSONAL_LINKS = {
  github: 'https://github.com/Dhruv-Mishra',
  linkedin: 'https://www.linkedin.com/in/dhruv-mishra-id/',
  codeforces: 'https://codeforces.com/profile/DhruvMishra',
  cpHistory: 'https://zibada.guru/gcj/profile/Dhruv985',
  email: 'mailto:dhruvmishra.id@gmail.com',
  phone: 'tel:+919599377944',
  // One stable address: a per-release query made search engines index stale copies.
  resume: '/resources/resume.pdf',
} as const;

/** Project repository links */
export const PROJECT_LINKS = {
  invoke: 'https://github.com/Dhruv-Mishra/Invoke-Voice',
  jarvis: 'https://github.com/Dhruv-Mishra/AudioControlledAgenticWebsite',
  jarvisDemo: 'https://jarvis.whoisdhruv.com',
  fluentui: 'https://github.com/microsoft/fluentui-android',
  cropio: 'https://github.com/Dhruv-Mishra/Cropio-ImageEditor',
  courseEvaluator: 'https://github.com/Dhruv-Mishra/Course-Similarity-Evaluator',
  ivc: 'https://github.com/Dhruv-Mishra/Instant-Vital-Checkup-IVC',
  portfolio: 'https://github.com/Dhruv-Mishra/portfolioWebsite',
  recommender: 'https://github.com/Dhruv-Mishra/Age-and-Context-Sensitive-Hybrid-Entertaintment-Recommender-System',
  atomvault: 'https://github.com/Dhruv-Mishra/AtomVault',
  bloomfilter: 'https://repository.iiitd.edu.in/jspui/handle/123456789/1613',
  portSolace: 'https://github.com/Dhruv-Mishra/VoxelGame',
  portSolaceDemo: 'https://port-solace.vercel.app',
} as const;

/** Site metadata */
export const SITE = {
  url: 'https://whoisdhruv.com',
  name: 'Dhruv Mishra',
  title: "Dhruv's Sketchbook",
} as const;
