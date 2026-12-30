# API

These endpoints serve the portfolio UI. They are not a versioned third-party API. This guide intentionally excludes private, administrative, diagnostic, and gated endpoints.

## Browser-Facing Endpoints

| Method and path | Purpose | Notes |
|---|---|---|
| `POST /api/chat` | Generate a grounded chat reply | Accepts `messages`, an optional allowlisted `model`, and an optional JPEG, PNG, or WebP data URL under 180 KiB decoded. Replies include text, a signed assistant message, and optional validated UI action data. |
| `POST /api/chat/suggestions` | Generate two follow-up prompts | Accepts recent user/assistant messages and returns `{ "suggestions": string[] }`; failure returns an empty list. |
| `POST /api/voice/session` | Mint a Gemini Live session | Returns a one-use token restricted to the configured audio model and generation settings. Accepts `lowNetwork` and a validated page snapshot including allowlisted `focus`. Resumption stays on the browser socket. |
| `POST /api/voice/facts` | Retrieve live voice context | Accepts a site-fact query up to 240 characters and returns a compact fact snippet for a Live tool response. |
| `GET /api/tts` | Read local TTS status | Returns queue, public settings, and voice revision when the active TTS role is local. |
| `POST /api/tts` | Synthesize speech | Requires `text`. Normal responses are WAV; set `stream: true`, `?stream=1`, or `Accept: application/x-ndjson` for chunked PCM frames. |
| `GET /api/guestbook` | Read approved guestbook entries | Returns approved entries (including optional mini-sketch SVG data) from the notes database. |
| `POST /api/guestbook` | Submit a guestbook entry | Accepts a name, message, and optional quantized vector polyline `sketch`; the note is stored as pending and emailed to Dhruv with a private `/guestbook/review/<key>` link that approves or declines it. |
| `POST /api/feedback` | Submit website feedback | Accepts `bug`, `idea`, `kudos`, or `other`, plus a message and optional contact/page metadata. Stored privately and emailed to Dhruv. |

`POST /api/chat` accepts an omitted model as the default selection. Unsupported model identifiers, oversized request bodies, invalid image types, and images sent to text-only models are rejected. See [AI and RAG](ai-and-rag.md) for the current allowlist.

## TTS Streaming

The streaming TTS response is newline-delimited JSON. It begins with a `ready` frame, emits one or more `chunk` frames containing PCM16 audio data, and finishes with `done`. The ready frame identifies the sample rate and worker-reported voice revision. Cache misses stream progressively; canceling the response detaches that subscriber. A full synthesis queue returns HTTP 429 with `Retry-After` before streaming starts; cached and already-shared utterances bypass this check. The normal response is `audio/wav`. The legacy `speed` field is accepted but ignored.

The active public TTS path can be served by a different internal node than the app process. Clients should use the same-origin endpoint, not a gateway address. See [TTS](tts.md).

## Request Controls

- State-changing browser routes validate the configured site origin. TTS `POST` requires an explicit allowed `Origin` header.
- Nginx applies request limiting to API paths. The application adds in-memory, per-IP limits: chat is 20 per 5 minutes, suggestions 10 per 5 minutes, voice sessions 8 per 5 minutes, voice facts 20 per 5 minutes, TTS 24 per minute, guestbook 3 per 10 minutes, and feedback 3 per hour.
- Application limits are in-memory sliding windows per Node process. They are not a distributed quota service, so multi-node protection also depends on the reverse proxy and edge configuration.
- The Nginx template restores visitor IPs only from configured Cloudflare address ranges. Keep that list current when maintaining the proxy.
- The Content-Security-Policy lives in `portfolio/lib/contentSecurityPolicy.ts` and once in the Nginx template's `map`; `lib/__tests__/contentSecurityPolicy.test.ts` keeps them identical. The only analytics is Cloudflare Web Analytics.

## Error Handling

The routes use standard HTTP errors for invalid requests, origin failures, rate limits, unavailable dependencies, and internal failures. Rate-limit responses include `Retry-After`. Chat provider failures return a marked degraded static reply instead of silently changing to a different selected model. Voice session input and origin errors are rejected before token minting; warming-up and unavailable-service responses remain retryable in the voice HUD.

## Documentation Map

| Guide | Use it for |
|---|---|
| [Architecture](architecture.md) | Runtime boundaries and request flow |
| [API](api.md) | Browser-facing endpoint contracts and controls |
| [AI and RAG](ai-and-rag.md) | Model selection, retrieval, and server configuration |
| [TTS](tts.md) | Pocket TTS behavior and gateway operations |
| [Deployment](deployment.md) | Promotion, container delivery, rollback, and operator checks |