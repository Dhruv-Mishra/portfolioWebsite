# Dhruv's Sketchbook

The source for [whoisdhruv.com](https://whoisdhruv.com), an interactive portfolio built as a hand-drawn engineering sketchbook. It combines a command-line interface, grounded multimodal AI chat, project case studies, custom speech, a public guestbook, and a small discovery layer that rewards exploration.

Built by Dhruv Mishra, a software engineer at Microsoft who builds AI agents and Azure backend services. [Resume (PDF)](https://whoisdhruv.com/resources/resume.pdf) · [LinkedIn](https://www.linkedin.com/in/dhruv-mishra-id/)

[Visit production](https://whoisdhruv.com) · [Preview staging](https://staging.whoisdhruv.com) · [Read the app guide](portfolio/README.md)

## Documentation

- [Architecture](docs/architecture.md)
- [API](docs/api.md)
- [AI and RAG](docs/ai-and-rag.md)
- [TTS](docs/tts.md)
- [Voice agent](docs/voice-agent.md)
- [Deployment](docs/deployment.md)
- [Sketchbook redesign](docs/sketchbook-redesign.md)
- [Look and feel](docs/look-and-feel.md)

## Screenshots

| Home | About and resume |
|---|---|
| ![Sketchbook home with terminal and featured projects](docs/screenshots/home-desktop.webp) | ![About note with resume download and experience timeline](docs/screenshots/about-desktop.webp) |

| Projects | Chat |
|---|---|
| ![Project sticky notes taped to the page grid](docs/screenshots/projects-desktop.webp) | ![Chat page](docs/screenshots/chat-desktop.webp) |

| Stickers | Settings |
|---|---|
| ![Sticker collection](docs/screenshots/stickers-desktop.webp) | ![Settings and model controls](docs/screenshots/settings-desktop.webp) |

| Guestbook | |
|---|---|
| ![Guestbook wall](docs/screenshots/guestbook-desktop.webp) | |

## Experience

- **Sketchbook UI:** real paper, canvas, and chalkboard textures with paper-stock palettes, textured and torn notes, a cork pin board whose notes fly out and pin back, viewport-filtered doodles and wear you can tune in Settings, a handwritten or clean reading font, 3D paper and foil interactions, shareable `/projects/[slug]` case studies (with Polaroid OG cards), the `/notes` Engineering Lab Notebook (`/notes/[slug]` + `/notes.md`), a neofetch-style terminal (`arch`, `notes`, `draw`, and more), lazy Chalk/Pen Doodle Mode, page-leaf transitions, sound, and hidden interactions.
- **Grounded chat:** a local Markdown corpus (`content/facts/` + `content/notes/`) and committed embeddings shape server-built context; credentials remain server-side. Contextual "Ask AI Dhruv" buttons hand off focused prompts into `/chat` or Voice, and both Voice and Chat show a live Agent Scratchpad for tool-call traces.
- **Exact model selection:** seven allowlisted choices: Groq Qwen 3.8 27B, three NVIDIA models, and three self-hosted local-agent models (Qwen3.5 4B, LFM3 1.7B, and LFM3 Omni 2B for images). Replies stream into the note as they are generated. Images appear only for vision-capable models, and a provider failure returns a local fallback without changing the selected model.
- **Voice and workflows:** a live voice agent over Gemini WebSocket, plus browser-native or local Whisper input and Pocket TTS with device-speech fallback in chat, along with guestbook (with optional mini-sketch doodles), feedback, stickers, and validated chat actions.

For the component, API, runtime, and delivery boundaries behind these surfaces, read the [architecture HLD](docs/architecture.md).

Some commands and interactions intentionally remain undocumented so the site keeps its discovery layer.

## AI Chat

The chat boundary is deliberately narrow: model and provider IDs are server-allowlisted, provider keys never reach the browser, assistant history is signed before reuse, requests are origin-checked and rate-limited, and remote replies are sanitized before rendering.

Image attachments are request-scoped and never persisted to local storage. Before upload, the browser:

1. Accepts JPEG, PNG, or WebP files up to 10 MB.
2. Corrects browser decoding and renders onto a high-quality canvas.
3. Downscales the longest edge to at most 1280 px.
4. Encodes JPEG at a quality floor of 0.60, progressively reducing dimensions until the image is at most 128 KiB.

This keeps enough detail for screenshots and visual questions while reducing base64 overhead, provider latency, and request-size failures. When a selected provider is unavailable, the route returns the local static fallback rather than silently switching models.

### Models

| Runtime | Model | Capability |
|---|---|---|
| Groq | Qwen 3.8 27B | Recommended, fast, vision |
| NVIDIA | MiniMax M3.1 Flash | Vision; research and development use only |
| NVIDIA | DeepSeek V4.1 Flash | Fast, vision |
| NVIDIA | Nemotron 3.5 Super VL 120B | Reasoning, vision |
| Local agent | Qwen3.5 4B, LFM3 1.7B, and LFM3 Omni 2B on a self-hosted Arm VM | Text and vision; one shared CPU queue |

The picker reads a short-lived, same-origin status snapshot. It can flag configured-unavailable models, display deployment-canary models, and replace the local-agent label with its healthy backend model name. A failed request marks that model as having issues for the current tab; it never causes a silent model switch.

### Chat Actions

The LLM is not given arbitrary browser or operating-system access. Recognized requests resolve through a deterministic, validated action layer with six tool families:

| Tool | Allowed result |
|---|---|
| Navigate | Open home, about (which hosts the resume), projects, notes, chat, guestbook, stickers, or settings |
| Project | Open one of the nine allowlisted project detail modals |
| Open link | Open approved profile, contact, resume, project source, demo, or research links |
| Appearance | Switch light/dark theme or enter/exit disco mode |
| Feedback | Open the feedback note |
| Voice | Start native voice mode on the current route |

Action chips and contextual follow-up suggestions cover the same allowlist, so suggested actions cannot grant capabilities beyond those the router already validates.

## High-Level Design

```mermaid
flowchart LR
	Browser[Browser] --> Edge[Cloudflare edge]
	Edge --> Nginx[Nginx on Linux VMs]
	Nginx --> App[Next.js standalone app]
	App --> Pages[App Router pages]
	App --> Chat[Chat API]
	Chat --> Facts[Markdown facts and embeddings]
	Chat --> Models[Groq, NVIDIA, or local model]
	App --> TTS[Pocket TTS gateway]
	App --> GitHub[Guestbook and feedback]
	Browser --> Whisper[Browser Whisper worker]
```

```mermaid
flowchart LR
	Dev[dev/lkg] --> CI[Checks and multi-architecture image]
	CI --> Stage[deployed/staging]
	Stage --> Approval[Production approval]
	Approval --> Prod[deployed/production]
	Prod --> Fleet[Linux VM fleet]
	Fleet --> Status[Model status API]
	Status --> Picker[Model picker]
```

Deploy health checks validate each VM, release SHA, and TTS synthesis before activation. A runner-only Cloudflare bot challenge is warning-only after those VM-local checks pass; other public-edge non-200 responses fail the deployment.

### Stack

- Next.js 16 App Router, React 19, and strict TypeScript 6
- Tailwind CSS 4, pure CSS `linear()` springs + WAAPI flights (no `framer-motion`), and Lucide icons
- OpenAI v7 SDK for Groq, NVIDIA, and self-hosted local-agent endpoints
- Transformers.js for local transcription and Pocket TTS 2.1 for server speech
- Vitest 5 and ESLint 9
- Dockerized standalone output on Linux VMs behind Cloudflare and Nginx

## Local Development

Requirements: Node.js 22 or newer and npm 10.9.8.

```bash
git clone https://github.com/Dhruv-Mishra/dhruvwebsite.git
cd dhruvwebsite/portfolio
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The committed embedding bundle supports local builds without provider credentials; online chat, GitHub workflows, and custom speech require their corresponding server-side configuration.

| Command | Purpose |
|---|---|
| `npm run dev` | Start the development server |
| `npm run build` | Generate embeddings when configured and build standalone output |
| `npm run start` | Run the production server locally |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | Run the TypeScript compiler without emitting files |
| `npm run typecheck:native` | Run the sub-second native `tsrs` checker |
| `npm test` | Run the Vitest suite |

Configuration, container setup, Pocket TTS requirements, and deployment contracts are documented in [portfolio/README.md](portfolio/README.md).

## Repository

```text
portfolio/app/              pages, public routes, and API handlers
portfolio/components/       sketchbook UI and interactive surfaces
portfolio/content/facts/    retrieval corpus for grounded chat
portfolio/content/notes/    Engineering Lab Notebook markdown entries
portfolio/context/          React providers
portfolio/hooks/            client controllers and persistence
portfolio/lib/              models, actions, integrations, and tests
portfolio/public/           fonts, media, sounds, and static assets
portfolio/scripts/          build, smoke-test, and deployment tooling
docs/screenshots/           curated GitHub screenshots
```

## Deployment

Development is promoted through environment branches:

```text
dev/lkg -> deployed/staging -> deployed/production
```

- `deployed/staging` deploys Docker images to [staging.whoisdhruv.com](https://staging.whoisdhruv.com).
- `deployed/production` deploys to [whoisdhruv.com](https://whoisdhruv.com) after the production environment gate.
- Each environment has separate signing, access, provider, and speech credentials.
- Deploy workflows validate VM identity, image architecture, runtime health, TTS synthesis, and deployed SHA before retaining a rollback release. A runner-only Cloudflare bot challenge is warning-only only after VM-local checks pass; other public-edge non-200 responses remain fatal.

Cloudflare provides the public edge; Nginx routes traffic to the standalone Next.js service on the VM fleet. The complete operational contract lives in [portfolio/README.md](portfolio/README.md).

## Contributing

Start with [AGENTS.md](AGENTS.md), then read the nearest directory-level guide before editing. Preserve the runtime Markdown routes, retrieval corpus, hidden discovery layer, theme support, accessibility, and mobile behavior. Run lint, type checking, and relevant Vitest coverage before opening a pull request.
