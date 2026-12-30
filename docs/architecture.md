# Architecture

This HLD describes the deployed system as implemented today, not a target-state design. The public overview and product screenshots are in [the root README](../README.md); endpoint contracts, operator procedures, and model details remain in their focused guides.

## System Context

```mermaid
flowchart LR
  Browser[Browser: React UI and local voice features]
  Cloudflare[Cloudflare edge: CDN cache and public TLS]
  Nginx[Cloudflare-restricted Nginx origin]
  App[Next.js standalone application on Node 22]
  TtsGateway[Next.js TTS gateway role]
  TtsWorker[Persistent Pocket TTS Python worker]
  Models[Groq, NVIDIA, or configured local model endpoint]
  Notes[Cloudflare D1 and Email Sending]

  Browser --> Cloudflare --> Nginx
  Nginx -->|application routes| App
  Nginx -->|/api/tts: local role or private gateway| TtsGateway
  TtsGateway --> TtsWorker
  App --> Models
  App --> Notes
```

Cloudflare is the public edge for CDN caching and TLS. The application does not currently place a Cloudflare Worker or other edge-compute service in the request path. Nginx accepts the Cloudflare origin path, enforces proxy and request controls, serves selected static assets from the standalone release, and forwards application traffic to Node.

## Design Boundaries

| Boundary | Responsibility | Explicitly not responsible for |
|---|---|---|
| Browser | Interactive UI, local preference state, image preparation, browser speech recognition, and playback | Provider credentials, server actions, and GitHub tokens |
| Cloudflare | Public TLS, CDN behavior, and the public ingress layer | App-route execution or a durable queue |
| Nginx | Cloudflare peer policy, static file serving, reverse proxying, caching, and request-rate controls | Business logic or model selection |
| Next.js App Router | Pages, API contracts, request validation, chat assembly, GitHub integrations, and local TTS orchestration | Cross-request durable job scheduling |
| Provider and gateway integrations | Model inference, issue storage, and speech synthesis | Browser session authority or arbitrary tool access |

The important distinction is that the system has ingress policies and per-process limits, but no dedicated global LLM queue, broker, or Cloudflare Worker. The only explicit request queue is local to Pocket TTS and protects one synthesis worker.

## Frontend HLD

### Rendering and interaction model

- The app uses Next.js 16 App Router with React 19 and strict TypeScript. Server components are the default; client components own browser state, effects, gestures, sound, and other interactive behavior.
- The visual shell is intentionally more product-like than a document site: it includes the sketchbook navigation, terminal (including `arch` live topology, `notes`, and `draw` commands), project cards/modals and shareable `/projects/[slug]` case-study pages (with static Polaroid OG cards), the `/notes` Engineering Lab Notebook (`/notes/[slug]` and `/notes.md`), contextual `<AskAiButton />` handoffs (allowlisted voice `focus` + `/chat` prompt handoff), live Agent Scratchpad tool-call traces in Voice & Chat, settings, feedback, guestbook (with optional quantized vector mini-sketches), and a mobile chat composition. Theme and appearance state combine `next-themes` light/dark switching with CSS custom-property paper stocks (`cream`, `blueprint`, `kraft`, `sage`), look-and-feel attributes for surfaces, note materials, decorations, and wear ([look and feel](look-and-feel.md)), directional React 19 `<ViewTransition>` page-leaf transitions, and one delegated pointer controller for planar and 3D paper/foil tilt.
- Animations live in `app/motion.css` (entrances, exits, page turns), `components/ui/Presence.tsx`, and native WAAPI (`lib/flight.ts`, `lib/fasteners.ts`) — `framer-motion` is not used. Margin doodles mount client-only via viewport-filtered `SketchbookDecorClient`, the about portrait ships a dedicated `aboutPhoto-256.webp`, and `lib/lookBoot.ts` preloads first-paint surface textures with AVIF + WebP support.
- Internal links share `RouteLink`. The progress note follows the router's pending state, leaving the current page visible until its replacement is ready. Primary pages warm after load on fast connections; the chat tab waits for intent and the home chat and terminal mount near the viewport.
- The Projects route includes the project dialog so taps do not wait for another download. Chat loads it on demand. Lazy dialogs and voice startup show cancellable feedback during downloads. Voice waits for the call controls before starting the session. Disco and Chalk/Pen Doodle Mode also load on demand; haptics share one lazy touch-gated engine.
- `next.config.ts` produces standalone output, replaces runtime image optimization with a loader that picks pre-sized files (`lib/imageLoader.ts`), sets browser-facing security and cache headers, and pins a consistent build ID for multi-origin releases.
- Static resources and selected Next assets can bypass Node at Nginx. Public pages receive CDN-oriented cache headers; API routes are not treated as cacheable page content.

### Native voice agent

- Voice mode starts from the homepage note, settings, or chat and stays on the current route. A module singleton owns the live WebSocket; the HUD is a board that drops over the page and rolls up into an edge halo with AI Dhruv's portrait and a hangup control. The browser talks to a live audio model over WebSocket using a one-use ephemeral token from `/api/voice/session`, and `setupComplete` gates readiness.
- PCM does not transit the origin. Browser playback uses a bounded prebuffered queue with resynchronization and short fades. Full-duplex capture requests browser echo cancellation and noise suppression; barge-in flushes scheduled playback.
- Post-ready failures use provider session resumption with a freshly minted token. Exhausted recovery fully tears down media and leaves a retryable HUD.
- Site tools are a shared, model-agnostic registry. Chat actions and the live function-calling path use the same names. Voice can pull a sanitized current-page context after client-side navigation.

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> intro: enter voice
  intro --> live: socket ready + first greet complete
  live --> exiting: hangup
  exiting --> idle: farewell finished
```

HUD phases are `idle`, `intro`, `live`, and `exiting`. `VoiceAgentPhase` overlays that HUD: `idle`, `entering`, `connecting`, `listening`, `thinking`, `speaking`, `acting`, `exiting`, and `error`.

```mermaid
flowchart TB
  subgraph HUD["HUD"]
    HIdle[idle] --> HIntro[intro]
    HIntro --> HLive[live]
    HLive --> HExiting[exiting]
    HExiting --> HIdle
  end
  subgraph Phase["VoiceAgentPhase overlay"]
    PIdle[idle] --> PEntering[entering]
    PEntering --> PConnecting[connecting]
    PConnecting --> PListening[listening]
    PListening --> PThinking[thinking]
    PThinking --> PSpeaking[speaking]
    PSpeaking --> PListening
    PSpeaking --> PActing[acting]
    PActing --> PListening
    PListening --> PExiting[exiting]
    PConnecting --> PError[error]
  end
  HIntro -.-> PEntering
  HLive -.-> PListening
  HExiting -.-> PExiting
```

```mermaid
flowchart LR
  UI[Voice UI] -->|POST /api/voice/session| Session[Next origin]
  Session -->|ephemeral token + setup| UI
  UI -->|"Gemini WSS 16 kHz in / 24 kHz out"| Live[Gemini Live]
  Live -->|audio + tool calls| UI
  UI -->|on-demand POST /api/voice/facts| Facts[Next origin]
  Facts -->|compact facts| UI
```

PCM never goes through the origin. Non-model voice media is silenced while model PCM plays, and barge-in fades and flushes scheduled playback. Voice HUD FLIP ignores agent listen/speak phase.

### Voice and media in the browser

```mermaid
flowchart LR
  Mic[Microphone input] --> VoiceChoice{Selected voice input}
  VoiceChoice --> Native[Browser native speech recognition]
  VoiceChoice --> Whisper[Transformers.js Whisper in a Web Worker]
  Native --> Composer[Chat composer]
  Whisper --> Composer
  Composer --> Chat["/api/chat"]
  ChatReply[Chat response] --> Tts["/api/tts or device speech"]
  Tts --> Playback[Browser audio playback and cache]
```

- Voice input is browser-local: the user can select native speech recognition or an optional Whisper pipeline loaded through a Web Worker. The model is downloaded and cached by the browser rather than sent to an application STT endpoint.
- Before a vision request leaves the browser, the client accepts only JPEG, PNG, or WebP, corrects and resizes it on canvas, and reduces it to the chat route's bounded image payload.
- The model picker is driven by the registry. It exposes image attachment only when the active model advertises vision support.
- Generated custom speech is cached by the playback layer. Device speech remains an output fallback when custom voice cannot be used.

## Backend HLD

### Application routes and trust boundary

Route handlers run in the Node.js runtime. They validate at the application boundary before reaching an upstream integration:

1. Origin validation rejects cross-origin use of the expensive routes.
2. Nginx rate limits the request path, then an in-memory Node limiter applies a second per-IP limit within that process.
3. Routes bound body size, message history, image content, model identifiers, and action parameters.
4. Server-only configuration supplies provider keys, signing material, GitHub tokens, and speech credentials. `NEXT_PUBLIC_*` values are the only intentionally browser-visible configuration.

The in-process rate limiter is local to each Node process. It complements the reverse-proxy policy; it is not a distributed counter shared across all origins.

### Chat request flow

```mermaid
flowchart TD
  Request[POST /api/chat] --> Guard[Origin, rate, body, model, image, and history checks]
  Guard --> Intent{Deterministic allowed action?}
  Intent -->|yes| Action[Validated UI action response]
  Intent -->|no| Context[Build system context]
  Context --> Retrieval[Retrieve grounded facts]
  Retrieval --> Bundle[Committed facts.embeddings.json]
  Retrieval --> Lexical[Forced topic fact, then tag and rare-word matches]
  Lexical --> Prompt[Bounded prompt]
  Prompt --> Provider[Provider for the selected allowlisted model]
  Provider --> Tools{Site tool calls?}
  Tools -->|yes| ToolAction[Validate calls into one ActionExecution]
  Tools -->|no| Reply[Sanitize, sign, and return reply]
  ToolAction --> Reply
  Provider -->|unavailable or failed| LocalFallback[Contextual local static reply]
```

- Assistant turns must carry a valid server HMAC before they can be reused as chat history. User turns and validated history are clipped to the route limits.
- The action layer is allowlisted. A deterministic router answers clear requests without an LLM call; tool-capable models get seven site tools (navigate, theme, project, link, feedback, preference, voice) for everything else. Tool arguments are parsed with the voice agent's validators and merged into one `ActionExecution`, so the model can return only constrained navigation, project, appearance, link, feedback, preference, or voice-mode actions; it does not grant arbitrary browser or operating-system access.
- The route creates a bounded request deadline and aborts individual provider attempts when their budget expires. Provider SDK retries are disabled at the client configuration point.
- The chat client asks for a streamed reply: once a provider is called, the route returns NDJSON `delta` events and a final signed `done` event. Requests without `stream: true`, validation errors, canned intents, and pre-provider fallbacks get one JSON response.

### Retrieval-augmented generation

```mermaid
flowchart LR
  Facts[content/facts Markdown] --> Build[build-embeddings script]
  Build --> Bundle[lib/facts.embeddings.json committed bundle]
  Bundle --> Runtime[Runtime retrieval]
  Query[Latest user message, earlier turns for follow-ups] --> Runtime
  Runtime --> Anchors[Always include anchor facts]
  Runtime --> Ranked[Top relevant non-anchor facts]
  Anchors --> Prompt[Chat system context]
  Ranked --> Prompt
```

The retrieval bundle is built from the Markdown fact corpus and committed so runtime deployment does not depend on regenerating embeddings. Topical facts are chosen lexically from the latest message (curated tag phrases plus words specific to one to three facts); the query embedding only breaks ties between equal lexical scores. Local development and CI can use deterministic hashed n-gram embeddings instead. If query embedding fails, ties keep priority order instead of failing the chat request.

### LLM providers and selection

| Selection | Current provider path | Capability handling | Failure behavior |
|---|---|---|---|
| Recommended default | Groq Qwen 3.8 27B | Vision-capable | Local static fallback when unavailable |
| 3 NVIDIA selections | NVIDIA's OpenAI-compatible endpoint | Per-model vision and sampling compatibility | Local static fallback when unavailable |
| Local agent | Self-hosted gateway (LFM3 1.7B text, LFM3 Omni 2B vision) | Optional; each model shows healthy while the gateway serves it | Local static fallback when unavailable |

The route accepts only IDs in the model registry. A model selection maps to its configured provider path; the application does not silently swap the user's selected model for a different model after a provider failure. The picker fetches a short-lived same-origin status snapshot that can identify configured-unavailable models, deployment canaries, and the healthy local-agent backend name. It also marks a failed model in the current browser tab without persisting that signal or changing the selected route. See [AI and RAG](ai-and-rag.md) for the active registry and configuration requirements.

## TTS HLD

```mermaid
flowchart LR
  Browser[Same-origin browser request] --> Edge[Cloudflare and Nginx]
  Edge --> Route["/api/tts"]
  Route --> Role{TTS node role}
  Role -->|local| Local[Local Next.js TTS route]
  Role -->|remote| Gateway[Configured private TTS gateway]
  Gateway --> Local
  Local --> Slot[One active synthesis slot and bounded local queue]
  Slot --> Worker[Persistent Pocket TTS Python worker]
  Worker --> Stream[WAV or NDJSON PCM frames]
  Stream --> Browser
```

- `POST /api/tts` validates origin, IP rate, content length, body shape, text, and synthesis options. It returns WAV by default or streamed NDJSON audio frames when requested.
- A local TTS role runs Pocket TTS in a persistent Python child process. A remote role has Nginx forward only `/api/tts` over the configured private gateway path.
- Synthesis concurrency is fixed at one. A bounded in-memory queue accepts waiting work up to the configured limit and returns `429` when full. This queue exists to protect the local speech worker; it is not an LLM queue or a durable message system.
- The worker emits 24 kHz PCM16 chunks. Nginx disables buffering and caching for the streaming TTS route so playback can begin before the full synthesis completes.
- The container supplies Python and the CPU Pocket TTS runtime. The persistent cache stores model artifacts and derived voice state on the local TTS role.

See [TTS](tts.md) for the endpoint contract, role configuration, and smoke checks.

## Ingress, Caching, and Load Behavior

| Layer | Implemented behavior | Scope and limitation |
|---|---|---|
| Cloudflare | Public TLS and CDN caching for cacheable content; static pages opt out of HTML rewriting with `no-transform` | HTML is edge-cached only with the Cache Rule in [Deployment](deployment.md#edge-html-caching); no application Worker or shared queue |
| Nginx | Accepts allowed Cloudflare peers, serves static files, proxy-caches eligible pages, disables API caching, and applies `limit_req` controls | Per-origin reverse-proxy control; not business logic |
| Next.js route handlers | Origin checks, bounded JSON and media parsing, deadlines, and per-IP in-memory limits | Limit state is per Node process |
| Chat providers | Request-scoped deadline and abort propagation | No background retry worker or durable provider job |
| Local TTS | One active synthesis and bounded pending work | In-memory protection for the TTS role only |

Nginx and Next both defend the request boundary because they cover different failure modes: the proxy rejects excess traffic before it reaches Node, while the route enforces semantic request bounds and protects direct application execution. This is defense in depth, not a claim of globally coordinated rate limiting.

## Data and Integration Ownership

| Data or integration | System of record | Access path |
|---|---|---|
| Portfolio facts & lab notes | Markdown files under `portfolio/content/facts/` and `portfolio/content/notes/` | Build-time embedding generation, `/notes` routes, and runtime bundle loading |
| Retrieval bundle | Committed `portfolio/lib/facts.embeddings.json` | Read-only server runtime import |
| Chat history integrity | Signed assistant payloads | Server verification before reuse |
| Guestbook, matrix wall and feedback | Cloudflare D1, with Cloudflare Email Sending for new-note emails | Server-side API token limited to D1 and Email Sending |
| Custom voice state | Persistent cache on the local TTS role | Server-only Python worker |
| Provider and deployment secrets | Environment and protected VM configuration | Server and workflow execution only |

Image attachments are request-scoped. The client reduces them before submission, and the route validates the resulting data URL before provider invocation. They are not treated as a persisted chat asset.

## Delivery and Operations

```mermaid
flowchart LR
  Dev[dev/lkg] --> PromoteStaging[Promote staging]
  PromoteStaging --> StagingRef[deployed/staging]
  StagingRef --> Checks[Install, lint, typecheck, and Vitest]
  Checks --> Image[Build multi-architecture GHCR image]
  Image --> Staging[Staging Linux VM deployment]
  Staging --> Approval[Production environment approval]
  Approval --> ProductionRef[deployed/production]
  ProductionRef --> Production[Serial production deployment]
```

- CI validates the package lock, runs lint, strict TypeScript checks, and Vitest before publishing the Docker image for `linux/amd64` and `linux/arm64`.
- Docker builds the Next standalone application and includes the Python Pocket TTS runtime. Deployment uses an immutable image digest on Linux VMs behind Cloudflare and Nginx; production promotes the digest staging verified for the same commit instead of rebuilding.
- The release flow moves from `dev/lkg` to `deployed/staging`, then to `deployed/production` only after the configured production approval. Production deployment has its own environment gate.
- Host validation checks identity, Docker, Nginx, runtime configuration, architecture, and TTS role. The local TTS role deploys first; remote roles follow. Health checks and TTS synthesis checks gate activation, and retained releases support rollback. A runner-only Cloudflare bot challenge is warning-only after VM-local checks pass; any other public-edge non-200 response remains fatal.
- Every origin in a rollout must serve the same `NEXT_BUILD_ID`; otherwise HTML from one origin could reference static assets absent from another.

The deployment mechanics and rollback procedures live in [Deployment](deployment.md). The [Dockerfile](../portfolio/Dockerfile), [Nginx template](../portfolio/nginx-cloudflare.conf), [Next configuration](../portfolio/next.config.ts), and route handlers under [the API directory](../portfolio/app/api) remain the executable source of truth.

## Documentation Map

| Guide | Use it for |
|---|---|
| [Architecture](architecture.md) | System boundaries, data flows, load behavior, and delivery shape |
| [API](api.md) | Browser-facing endpoint contracts and controls |
| [AI and RAG](ai-and-rag.md) | Model selection, retrieval, and server configuration |
| [TTS](tts.md) | Pocket TTS behavior and gateway operations |
| [Voice agent](voice-agent.md) | Native Gemini Live HUD, session, and barge-in |
| [Deployment](deployment.md) | Promotion, container delivery, rollback, and operator checks |