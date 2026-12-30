# Dhruv's Sketchbook

> An interactive engineering portfolio built like a physical desk: green chalkboard by night, stitched sketchbook paper by day, with a live terminal, interruptible voice AI, grounded multimodal chat, custom speech, and a few secrets tucked between the pages.

Built by **Dhruv Mishra** — software engineer at Microsoft working on AI agents and Azure backend services.

**[Visit whoisdhruv.com](https://whoisdhruv.com)** · [Staging preview](https://staging.whoisdhruv.com) · [Resume (PDF)](https://whoisdhruv.com/resources/resume.pdf) · [LinkedIn](https://www.linkedin.com/in/dhruv-mishra-id/) · [App & operator guide](portfolio/README.md)

[![Dhruv's Sketchbook home page in dark green chalkboard mode with the terminal, Talk and Resume notes, and the featured project clipboard](docs/screenshots/home-dark-desktop.webp)](https://whoisdhruv.com)

---

## Things Worth Trying

Most portfolios are static brochures. This one behaves like a desk you can poke at:

- **Talk out loud** — tap **Talk to AI Dhruv** for a live, interruptible Gemini voice call that can navigate pages, open projects, flip themes, fill forms, or run terminal commands while you talk (with a live **Agent Scratchpad** showing every tool call).
- **Pass a note (or drop an image)** — chat inline on the home page or on `/chat` across **7 selectable models** (Groq, NVIDIA, and three self-hosted local models on a $0 Arm VM), or toggle **Hear Dhruv** for custom server-side Pocket TTS speech.
- **Poke the terminal** — run `neofetch`, `arch`, `notes`, or `draw`, and see what turns up if you keep exploring.
- **Draw on the desk** — switch on **Chalk / Pen Doodle Mode** from **More** in the corner dock, or leave a hand-drawn mini-sketch taped to the public `/guestbook` wall.
- **Hunt the Sticker Drawer** — 11 stickers sit locked behind cryptic clues on `/stickers` (*"poking around pays off"*). Some commands and interactions stay undocumented on purpose.
- **Read it like an agent** — every core page also ships raw Markdown (`/index.md`, `/about.md`, `/projects.md`, `/notes.md`, `/resume.md`) alongside `/llms.txt` and `/llms-full.txt`.

---

## Inside the Sketchbook

| Light Sketchbook Home | Projects Wall |
|---|---|
| ![Light canvas sketchbook home with the cartoon Who is Dhruv? title, terminal, and featured project clipboard](docs/screenshots/home-desktop.webp) | ![Torn cardboard project cards taped to the sketchbook wall](docs/screenshots/projects-desktop.webp) |
| **About, Resume & Timeline** | **Engineering Lab Notes** |
| ![Cork pin board with inked notes, a portrait, and Resume and contact cards](docs/screenshots/about-desktop.webp) | ![Engineering Notes on green chalkboard with taped lined cards](docs/screenshots/notes-desktop.webp) |
| **Multimodal AI Chat** | **Public Guestbook** |
| ![Pass me a note chat page with Hear Dhruv, disco foil chip, and Qwen 3.8 27B vision picker](docs/screenshots/chat-desktop.webp) | ![Guestbook wall with sticky notes and mini-doodle composer](docs/screenshots/guestbook-desktop.webp) |
| **The Sticker Drawer** | **Customization & Settings** |
| ![The Sticker Drawer with 11 locked mystery sticker clues on chalkboard](docs/screenshots/stickers-desktop.webp) | ![Settings with paper stocks, reading font toggle, and AI model controls](docs/screenshots/settings-desktop.webp) |

---

## Under the Hood

### Tactile UI Without Heavy Runtime Overhead

- **A cartoon sketchbook:** painted canvas, cork and chalkboard pages with cel-shaded, inked props on top. The hand-lettered title drops in letter by letter, pages turn, and pins, tape and clips let go of notes as they fly open, all in CSS and native WAAPI (no `framer-motion`).
- **Tunable feel:** switch between handwritten (`Patrick Hand`) and clean (`Atkinson Hyperlegible`) paragraph fonts, paper stocks, doodle density, wear, sound effects, haptics, and reduced motion in `/settings`.
- **Deep case studies & writing:** 11 projects with shareable `/projects/[slug]` case studies and Polaroid Open Graph cards, plus an Engineering Lab Notebook at `/notes`.

### Grounded Multimodal AI, Voice & Guardrailed Tools

- **Grounded retrieval:** a versioned Markdown corpus (`portfolio/content/facts/` + `portfolio/content/notes/`) and committed embeddings shape server-built context. Contextual **"Ask AI Dhruv"** buttons hand off focused prompts into `/chat` or Voice.
- **Strict security boundary:** model and provider IDs are server-allowlisted, provider keys never reach the browser, assistant history is HMAC-signed before reuse, requests are origin-checked and rate-limited, and remote replies are sanitized before rendering.
- **Client-side image prep:** request-scoped attachments (JPEG/PNG/WebP up to 10 MB, never persisted) are decoded, downscaled to ≤ 1280 px, and progressively JPEG-encoded down to ≤ 128 KiB before upload.
- **Exact model execution:** a provider outage returns a local fallback instead of silently swapping models. The picker reads a short-lived same-origin status snapshot for availability, deployment canaries, and local-agent health.

| Runtime | Model | Highlights |
|---|---|---|
| Groq | `Qwen 3.8 27B` | Recommended default · fast · vision |
| NVIDIA | `DeepSeek V4.1 Flash` | Fast · vision |
| NVIDIA | `MiniMax M3.1 Flash` | Vision · R&D use only |
| NVIDIA | `Nemotron 3.5 Super VL 120B` | Reasoning · vision |
| Local agent (Arm VM) | `Qwen3.5 4B`, `LFM3 1.7B`, `LFM3 Omni 2B` | Self-hosted text & vision on one shared CPU queue |

- **Deterministic action layer:** neither chat nor voice gets arbitrary browser or OS access. Recognized intents pass through a validated router covering navigation, all 11 project modals, approved external links, appearance/disco mode, feedback, form fills, preferences, terminal commands (`25+` allowlisted site tools in Voice), and starting/ending voice sessions.
- **Speech pipeline:** full-duplex Gemini Live WebSocket voice agent with barge-in, browser-native or on-device Whisper (`Transformers.js`) dictation, and **Pocket TTS 2.1** server speech with automatic device-speech fallback.

### System Architecture

```mermaid
flowchart LR
	Browser[Browser + Whisper Worker] --> Edge[Cloudflare Edge]
	Edge --> Nginx[Nginx on 1 GB Linux VMs]
	Nginx --> App[Next.js 16 Standalone]
	App --> Pages[App Router + Raw Markdown]
	App --> Chat[Chat & Voice APIs]
	Chat --> Facts[Markdown Facts + Embeddings]
	Chat --> Models[Groq / NVIDIA / Local Arm LLM]
	App --> TTS[Pocket TTS Gateway]
	App --> GitHub[Guestbook & Feedback]
```

```mermaid
flowchart LR
	Dev[dev/lkg] --> CI[CI + Multi-Arch Docker Image]
	CI --> Stage[deployed/staging]
	Stage --> Gate[Production Approval]
	Gate --> Prod[deployed/production]
	Prod --> Fleet[Linux VM Fleet]
```

### Stack

- **Framework:** Next.js 16 App Router, React 19, strict TypeScript 6
- **Styling & Motion:** Tailwind CSS 4, CSS `linear()` springs, native WAAPI flights, Lucide icons
- **AI & Speech:** OpenAI v7 SDK (Groq, NVIDIA, local Arm agent), Gemini Live WebSocket, Transformers.js (local Whisper), Pocket TTS 2.1
- **Quality & Ops:** Vitest 5, ESLint 9, `tsrs` native typecheck, multi-arch Docker standalone deploys behind Cloudflare & Nginx

---

## Local Development

**Requirements:** Node.js 22+ and npm 10.9.8.

```bash
git clone https://github.com/Dhruv-Mishra/portfolioWebsite.git
cd portfolioWebsite/portfolio
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The committed embedding bundle lets local builds run without provider keys; live AI chat, voice, guestbook writes, and custom Pocket TTS require server-side env vars (see [portfolio/README.md](portfolio/README.md)).

| Command | Purpose |
|---|---|
| `npm run dev` | Start the Next.js development server |
| `npm run build` | Refresh embeddings (when configured) and build standalone output |
| `npm run start` | Serve the production build locally |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | Run strict TypeScript 6 checks |
| `npm run typecheck:native` | Run the sub-second native `tsrs` checker |
| `npm test` | Run the Vitest suite |

---

## Documentation & Repo Map

Detailed contracts live in focused guides so this page stays quick to read:

| Guide | Covers |
|---|---|
| [portfolio/README.md](portfolio/README.md) | App runtime facts, env vars, and local/operator commands |
| [docs/architecture.md](docs/architecture.md) | Component, API, runtime, and delivery boundaries |
| [docs/ai-and-rag.md](docs/ai-and-rag.md) | Model registry, retrieval ranking, and embeddings |
| [docs/voice-agent.md](docs/voice-agent.md) | Gemini Live HUD, PCM streaming, barge-in, and tool calling |
| [docs/tts.md](docs/tts.md) | Pocket TTS gateway roles, streaming, and smoke checks |
| [docs/api.md](docs/api.md) | Browser-facing HTTP endpoints and contracts |
| [docs/deployment.md](docs/deployment.md) | `dev/lkg -> deployed/staging -> deployed/production` promotion & VM fleet |
| [docs/sketchbook-redesign.md](docs/sketchbook-redesign.md) & [docs/look-and-feel.md](docs/look-and-feel.md) | Visual system, paper/chalkboard textures, and performance notes |

```text
portfolio/app/              App Router pages, API handlers, and raw .md / llms.txt routes
portfolio/components/       Sketchbook UI, terminal, voice HUD, and interactive surfaces
portfolio/content/facts/    Grounded retrieval corpus for chat and voice
portfolio/content/notes/    Engineering Lab Notebook Markdown entries
portfolio/hooks/            Client controllers, preferences, audio, and persistence
portfolio/lib/              Model registry, validated site tools, integrations, and tests
portfolio/public/           Fonts, textures, sounds, and static media
portfolio/scripts/          Build, embeddings, Cloudflare config, and VM deploy tooling
docs/screenshots/           Curated README screenshots
```

## Contributing

Start with [AGENTS.md](AGENTS.md), then read the nearest directory-level guide before editing. Preserve the runtime Markdown routes, retrieval corpus, hidden discovery layer, theme support, accessibility, and mobile behavior. Run `npm run lint`, `npm run typecheck`, and relevant Vitest tests before opening a pull request.
