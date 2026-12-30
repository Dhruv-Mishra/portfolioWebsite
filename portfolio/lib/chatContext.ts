// lib/chatContext.ts — Client-safe chat constants (NO system prompt — that's in chatContext.server.ts)
import { LLM_CLIENT_TIMEOUT_MS } from '@/lib/llmConfig';
import { pickRandom } from '@/lib/utils';

export const WELCOME_MESSAGE = "Hey :) Pass me a note — ask about work, projects, or whatever.";

// Generic fallback messages when no keyword match is found
const GENERIC_FALLBACKS = [
  "Hit a snag on my end — give it another shot.",
  "Pen ran out of ink :/ Try that again in a sec.",
  "That note got lost in transit. Ask me again?",
  "Blanked for a second there. Try once more.",
];

// Contextual fallback pools — matched against user prompt keywords via regex.
interface ContextualFallback {
  keywords: string[];
  messages: string[];
}

const CONTEXTUAL_FALLBACK_DEFS: ContextualFallback[] = [
  {
    keywords: ['project', 'portfolio', 'work', 'built', 'shipped', 'microsoft'],
    messages: [
      "Hiccup on my end — short version: AI agents & Azure backends at Microsoft, plus Invoke, Jarvis, and Cropio on the side. Full list is on /projects.",
      "Lost my train of thought for a sec. Check /projects for Invoke, Jarvis, Cropio, Port Solace, and the rest.",
    ],
  },
  {
    keywords: ['resume', 'cv', 'experience', 'education', 'skills', 'background', 'hire', 'hiring'],
    messages: [
      "Short version while I catch my breath: SWE at Microsoft (AI agents + 7B+/day Azure backends), IIIT Delhi 8.96 GPA. Resume PDF is on /about.",
      "Missed that beat — grab the one-page resume on /about for Microsoft, IIIT Delhi, and contest stats.",
    ],
  },
  {
    keywords: ['tech', 'stack', 'react', 'nextjs', 'typescript', 'rust', 'programming', 'coding', 'language', 'framework'],
    messages: [
      "Mostly C#, TypeScript, Python, and C++ — plus Azure, MCP, RAG, Docker, and Next.js. Try asking again in a sec.",
      "Quick answer: C#, TypeScript, Python, C++, Azure, Redis, and LLM/voice agents. Ping me again for details.",
    ],
  },
  {
    keywords: ['hobbies', 'free time', 'outside work', 'about you', 'yourself', 'who are you'],
    messages: [
      "Off the clock: lifting, chess, gaming, and overclocking PCs. More on /about.",
      "Lifting, chess, Witcher 3, modded Minecraft, and tuning DDR5 timings — check /about for the rest.",
    ],
  },
  {
    keywords: ['email', 'linkedin', 'twitter', 'github', 'contact', 'reach', 'socials', 'links'],
    messages: [
      "Reach me at dhruvmishra.id@gmail.com, or find GitHub (Dhruv-Mishra) and LinkedIn under More, in the corner.",
      "GitHub is Dhruv-Mishra, email's dhruvmishra.id@gmail.com — all my links are under More, in the corner.",
    ],
  },
];

// Auto-generate regex from keyword lists
const CONTEXTUAL_FALLBACKS = CONTEXTUAL_FALLBACK_DEFS.map(({ keywords, messages }) => ({
  pattern: new RegExp(`\\b(${keywords.join('|')})`, 'i'),
  messages,
}));

/**
 * Returns a fallback message contextual to the user's prompt.
 * Matches keywords via regex; falls back to a generic pool if nothing matches.
 */
export function getContextualFallback(userPrompt: string): string {
  for (const { pattern, messages } of CONTEXTUAL_FALLBACKS) {
    if (pattern.test(userPrompt)) {
      return pickRandom(messages);
    }
  }
  return pickRandom(GENERIC_FALLBACKS);
}

export const CHAT_CONFIG = {
  maxStoredMessages: 50,
  maxUserMessageLength: 500, // Max characters per user message
  responseTimeoutMs: LLM_CLIENT_TIMEOUT_MS, // Client-side timeout: abort fetch after this duration
  /**
   * Timeout for the follow-up suggestions fetch. Shorter than the main chat
   * timeout because suggestions are decorative — if they don't arrive in 8s the
   * user has almost certainly moved on, and a hanging request would otherwise
   * keep the loading spinner alive indefinitely on poor connections.
   */
  suggestionsTimeoutMs: 8000,
  storageKey: 'dhruv-chat-history',
  suggestionsStorageKey: 'dhruv-chat-suggestions',
} as const;
