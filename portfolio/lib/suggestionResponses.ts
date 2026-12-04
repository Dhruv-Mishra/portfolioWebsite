// lib/suggestionResponses.ts — Pregenerated canned replies for the
// pre-baked hardcoded suggestion chips on the chat page.
//
// When the user clicks one of these EXACT suggestion strings, we short-circuit
// the /api/chat round-trip and return the canned reply locally. This keeps the
// hardcoded chip path deterministic even when the backend is unavailable.
//
// Action-bearing suggestions (e.g. "Report a bug") are intentionally NOT
// in this map; they resolve through the client-safe action registry.

const RESPONSES: ReadonlyMap<string, string> = new Map([
  [
    "Tell me about your AI work",
    "At Microsoft I build LLM triage agents hooked into Kusto and service-health via MCP — cut routine on-call triage by ~40%. After hours I build voice agents like Invoke, Jarvis, and the one on this site.",
  ],
  [
    "What do you work on at Microsoft?",
    "Production AI agents and the Azure backends under them (7B+ requests a day). Lately: MCP triage agents, $240k/yr in infra savings, sandboxed PDF encryption, and maintaining Fluent UI Android.",
  ],
  [
    "What's your tech stack?",
    "Mostly C#, TypeScript, and Python, with C++, Kotlin, and SQL when needed. On the infra/AI side: MCP, RAG, llama.cpp, Azure (Service Fabric, Cosmos DB), Redis, Docker, and Next.js.",
  ],
  [
    "Tell me about Jarvis",
    "A voice dispatch agent I built for a freight demo — call it and it finds loads, negotiates rates, and submits quotes live over a WebSocket. Live at jarvis.whoisdhruv.com. Want me to pull up the card?",
  ],
  [
    "Tell me about Cropio",
    "A fast face-aware portrait cropper for clean profile pics without wrestling crop boxes. Want to see the project card?",
  ],
  [
    "What's the Escape the Matrix puzzle?",
    "A hidden puzzle trail starting in the home terminal and the sticker drawer. Wouldn't want to spoil it — go poke around, or run `matrix hint` in the terminal if you get stuck :)",
  ],
  [
    "What's disco mode?",
    "The sketchbook puts on neon lights, sparkles, and music — and yeah, it ties into the hidden sticker trail too. Hit the disco chip if you want to see it.",
  ],
  [
    "What projects have you worked on?",
    "Favorites: Invoke (voice-driven Copilot CLI agents), Jarvis (voice freight agent), Cropio, Port Solace (co-op browser voxel game), Fluent UI Android, and lock-free Bloom filter research. Full wall's on /projects.",
  ],
  [
    "How does Cropio work?",
    "Drop a photo in, it detects the face, frames a clean portrait crop automatically, and exports it in seconds.",
  ],
  [
    "Tell me about your time at IIIT Delhi",
    "CS & Applied Math with Honors (8.96 CGPA). Spent most of it doing competitive programming and lock-free data structure research at the Distributed Computing Lab.",
  ],
  [
    "What's your favorite language?",
    "C++, hands down. Fast, unforgiving, and keeps you honest about what the machine is actually doing.",
  ],
  [
    "How did you get into competitive programming?",
    "Started out of curiosity and got hooked. Hit Codeforces Expert (1703), CodeChef 5-star (2003), and global rank 291 in Google Code Jam 2023 Round A.",
  ],
  [
    "What do you enjoy most about your work?",
    "Shipping agents that genuinely save people time, then tuning the backend underneath until it's fast and cheap to run at scale.",
  ],
  [
    "Tell me about your research",
    "At IIIT Delhi's Distributed Computing Lab with Prof. Bapi Chatterjee, I built a lock-free C++ Counting Bloom Filter that hit 3x baseline throughput under heavy contention.",
  ],
  [
    "What are your hobbies?",
    "Lifting, chess, gaming, travel, longevity reading, and falling into PC overclocking rabbit holes.",
  ],
  [
    "Tell me about your PC build",
    "RTX 3080 Ti, i5-13600KF pushed to 5.5 GHz on the P-cores, and Hynix M-die DDR5 tuned from 5200 to 6400 CL32 with tight subtimings.",
  ],
  [
    "What games do you play?",
    "Witcher 3, MGSV, and Horizon are my all-time favorites. Also hit Immortal 2 in Valorant and host a modded Minecraft server on Azure for friends.",
  ],
]);

/**
 * Look up a pre-baked response for an EXACT hardcoded suggestion string.
 * Returns the canned reply if matched, otherwise null (caller should fall
 * back to the normal /api/chat round-trip).
 */
export function getSuggestionResponse(text: string): string | null {
  return RESPONSES.get(text) ?? null;
}

/** Diagnostic: every suggestion text the bypass map covers. */
export function getCannedSuggestionTexts(): readonly string[] {
  return Array.from(RESPONSES.keys());
}
