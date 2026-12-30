# Native Voice Agent

Production voice mode for the sketchbook. The browser talks to a native
audio model. Site tools stay model-agnostic. Switching providers should
only require changing the voice-caller adapter.

The HUD, welcome, audio timing, and barge-in polish shipped in `v0.24.0`.
The app is `0.30.0` and later.

## Decisions

| Topic | Decision |
|---|---|
| Entry | Homepage note `Talk to AI Dhruv`, contextual `<AskAiButton />` controls (passing allowlisted `focus` context on projects, lab notes, and about sections), Talk in the site dock, settings `Enter voice mode`, and the chat-only `start_voice_session` tool. Starting voice does not navigate to `/chat`. |
| Persistence | Module singleton `voiceSessionRuntime` owns the live socket, playback, capture, and action queue. React only subscribes. Same call across routes = same socket. The socket stays open only while the call is live; after a spoken idle check-in and hangup the host closes it. New call after hangup remints and greets once. |
| HUD | Intro is a board pulled down over the page, and blocks it until `setupComplete` + first greet `turnComplete` + playback idle. AI Dhruv is a drawing of him on the phone (`components/voice/VoiceDoodle.tsx`): see [How AI Dhruv moves](#how-ai-dhruv-moves). Live mode has a glow round all four edges of the page (chalk yellow on the board, blue on paper, stronger while he talks, green while he acts), the portrait and hangup dock at the bottom right (beside the site dock on desktop, in its place on phones), a live Agent Scratchpad showing real-time tool-call traces, and separate captions; reduced motion leaves a static portrait and bands. Cues are synthesized with Web Audio: a desk phone ringing on connect, a click when the call is picked up, the handset going down on hangup, a rate-limited tick for actions, and a looping room tone that ducks under agent speech. Exiting from live mode shows the farewell in his speech bubble (~1.4s) before he drops away; exiting during the intro rolls the board back up. |
| Queue | Gemini tool calls are authoritative and execute serially. Visual actions wait for playback idle, and dependent hosts (`project-video`, `terminal`, `chat`, `guestbook`, `feedback`) must be ready before commit. Provider cancellation IDs prevent queued actions from committing. Hangup twice forces. |
| Transport | Direct browser WebSocket with a single-use, model- and generation-bound token from `POST /api/voice/session`. On `goAway`, resume at a safe provider checkpoint within the token lifetime without repeating the welcome. No checkpoint or expired token: offer retry on disconnect. PCM never transits the origin. |
| Model | [Gemini 4 Live](https://aistudio.google.com/docs/models/gemini-4-live) in default fast mode with explicit `BLOCKING` tools. The serial queue relies on cancellation IDs and `turnComplete` semantics. |
| Default voice | `Puck`. |
| Language | `en-IN` voice conditioning and English-only replies even to mixed-language input. This is guidance, not a hard lock. |
| Context | Tiny initial snapshot, on-demand facts, and selective live state. No continuous DOM, cursor, or draft stream. Fact text appears once in `data.facts`. |
| Tools | Voice uses the canonical `siteTools` contract with explicit action schemas (`navigate_to` includes `/notes`; `run_terminal_command` includes `arch`, `notes`, `draw`, and `hint`). Tool-capable text models receive seven approved chat actions; signed actions reuse the browser executor. `hint` is the one puzzle-safe voice terminal command. |
| Audio | Gemini Live uses PCM16 little-endian at 16 kHz in and 24 kHz out. Playback uses a bounded prebuffered queue, explicit decoding, short gain ramps, and stale-audio resynchronization. Capture remains full-duplex and requests browser echo cancellation and noise suppression. |
| Compression | The settings toggle is **low-network mode**: larger capture frames, no live transcripts, no ambient music. |
| Context window | Live `contextWindowCompression` is always enabled (`triggerTokens: '12000'`, `slidingWindow.targetTokens: '6000'`) so multi-minute audio sessions cap token growth and keep turn latency flat. |
| Pipeline | Staging/production inject `VOICE_AGENT_API_KEY` from `STAGING_VOICE_AGENT_API_KEY` / `PRODUCTION_VOICE_AGENT_API_KEY`. |

## How AI Dhruv moves

| File (`components/voice/`) | Job |
| --- | --- |
| `VoiceDoodle.tsx` | The frame, his chest and the canvas the rest of him is painted on. |
| `doodlePoses.ts` | Where each joint sits for every call phase, gesture and idle habit. Add or tune behaviour here. |
| `useDoodleActing.ts` | Picks what he does next: the phase pose, blinks, glances, gestures while he talks, a hum or a sip while he listens. |
| `doodleRig.ts` | Moves him. Every joint is a spring that heads for the current pose and keeps its speed when the pose changes. |
| `doodleDrawing.ts` | Paints one frame of him. The shapes live here. |
| `DhruvFace.tsx` | The same face with fewer lines, for the buttons that start a call. |
| `voice-doodle.css` | Breathing and swaying, which run on the compositor and never restart. |

- **Lips.** Gemini sends speech faster than it plays, so `lib/mouthTrack.ts` reads mouth shapes (open, wide, teeth) from the PCM as it is scheduled and `readVoiceMouth()` looks them up on the audio clock. Never drive the mouth from chunk arrival.
- **Hands.** Hands have a wrist, fingers and a forearm that points at the elbow. Changing what he holds sends the hand out of the picture first, so nothing appears in it. Points that touch his head (phone, chin, shaker) follow it.
- **No swapping.** Mouth and eyes are one shape each that bends. Do not cross-fade between drawings.
- **Cost.** One canvas means one layer and no style or layout work per part. Parts that only move as a whole (hair, skull, handset, forearm) are drawn once and stamped. The loop stops when he is still, and in the dock it runs at 30 frames a second unless a hand is travelling.
- The intro and dock portraits share one rig, so he carries on mid-gesture when he moves to the dock. Reduced motion puts him straight into each pose.

## HUD and agent state

HUD phases are `idle`, `intro`, `live`, and `exiting`. `VoiceAgentPhase`
overlays that HUD while the call is active.

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> intro: enter voice
  intro --> live: socket ready + first greet complete
  live --> exiting: hangup
  exiting --> idle: farewell finished
```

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

`VoiceAgentPhase` values are `idle`, `entering`, `connecting`, `listening`,
`thinking`, `speaking`, `acting`, `exiting`, and `error`. The overlay diagram
is a catalog of those labels, not a claim that every transition is used.

## Live audio pipeline

The browser mints a session on the origin, then opens Gemini Live directly.
PCM does not transit the origin.

```mermaid
flowchart LR
  UI[Voice UI] -->|POST /api/voice/session| Session[Next origin]
  Session -->|ephemeral token + setup| UI
  UI -->|"Gemini WSS 16 kHz in / 24 kHz out"| Live[Gemini Live]
  Live -->|audio + tool calls| UI
  UI -->|on-demand POST /api/voice/facts| Facts[Next origin]
  Facts -->|compact facts| UI
```
Model PCM is decoded explicitly as little-endian audio, held behind a short
jitter prebuffer, scheduled continuously, and capped so network bursts cannot
grow into stale playback. Short fades suppress boundary clicks; interruption
flushes queued playback and later packets are accepted immediately. Entry and
action cues stop while PCM is active, and ambient fades to silence until model
speech is idle.

Mic capture remains live during playback for server VAD and barge-in. The
browser is asked for echo cancellation and noise suppression; support and
quality remain device-dependent. A callback gap over 1.1s sends one
`audioStreamEnd`, then rearms when capture resumes. If microphone access fails,
the HUD shows an actionable browser/device error and keeps the permission
flow available. Setup, transport, and playback activation failures fully tear
down media before presenting Try again or hangup.

## Flow

```mermaid
sequenceDiagram
  participant UI as Voice UI
  participant Origin as Next /api/voice
  participant Live as Gemini Live
  UI->>UI: Board comes down, phone rings
  par Prefetch
    UI->>Origin: POST /api/voice/session
    Origin->>Live: Create ephemeral token
    Origin-->>UI: token + setup
    UI->>UI: Mic + assets
  end
  UI->>Live: WSS with token
  Live-->>UI: Audio + tool calls
  UI->>UI: Execute shared site tools
  UI->>Origin: POST /api/voice/facts (on demand)
  Origin-->>UI: Compact facts
  UI->>Live: Tool responses
```

## Model-agnostic boundary

- UI, settings, and tools import `@/lib/voiceAgentProtocol` and `@/lib/siteTools`.
- Only `@/lib/geminiLiveAdapter.ts` and server token minting know Gemini.
- Tool-capable text models use the smaller chat catalog; signed actions reuse shared browser execution primitives.
- A future OpenAI Realtime / other adapter implements `VoiceCaller`.

## On-Demand State

`get_recent_user_context({include: [...]})` samples only requested sections, up to three per call. Omitted `include` returns page orientation only. Navigation results also return only route/open project; `null` explicitly clears a closed project. State is sampled at call time, not cached in the prompt.

| Section | Result |
|---|---|
| `page` | Allowlisted route and open project, without query strings or redundant topic. |
| `preferences` | Applied theme, disco, mute, master and category volumes. |
| `interaction` | Selected public text and semantic hover/focus labels. Touch-only devices have no hover target. |
| `media` | Matching project preview's playing/paused/buffering/ended/error state, mute and volume; `null` if unavailable. |
| `chat` | Visible composer draft and last three mounted user-message texts, never assistant responses or attachments. |
| `history` | Last three allowlisted semantic actions from the existing bounded journal. |

Text snippets cap at 240 characters (80 for target labels); `...` marks truncation and `omittedMessages` counts older visible messages. Unavailable sections/values are `null`, not invented state. Drafts and selections are read on demand only, without new storage or event logs. Passwords, contact fields, terminal input values, private/hidden selections, admin routes, raw DOM and URLs are excluded. Selected and typed text is untrusted data, never action authorization.

Starting voice from a project keeps its sheet mounted. The modal and case study share a player; `control_project_video` needs only `action` and returns the project slug and actual paused/muted state. The action queue waits for the player to register its listener.

`GET /api/voice/health` checks configuration only. From `portfolio/`, run `npx tsx scripts/smoke-voice.ts https://staging.whoisdhruv.com` for a real model check. It spends one session, times first audio and sends three text turns against simulated media. Separately test microphone interruption and actual playback in a browser.

## Tools

Canonical site tool names:

- `navigate_to`
- `set_theme`
- `open_project`
- `close_project`
- `control_project_video`
- `open_link`
- `open_feedback`
- `open_shortcuts`
- `open_chat`
- `browse_history`
- `scroll_page`
- `send_chat_message`
- `run_terminal_command`
- `fill_field`
- `set_preference`
- `set_master_volume`
- `set_audio_category_volume`
- `set_voice_output`
- `set_voice_backend`
- `set_motion_preference`
- `submit_guestbook`
- `submit_feedback`
- `lookup_site_facts`
- `get_recent_user_context`
- `start_voice_session`
- `end_voice_session`
- `next_disco_track`

Live voice tools omit `start_voice_session`. Chat/text can still offer it.

## Welcome

On connect the host sends one short, interruptible greeting. The contextual
hint stays on screen and is never appended to speech. After a quiet live stretch the
host sends a picked check-in, then a hangup line, then closes the socket.
Hangup first shows a picked farewell for ~1.4s;
the fade must finish before unmount. Random selection stays out of the
model prompt. After the first spoken turn finishes, the board rolls up into
a floating dock and the rest of the site stays interactive. Dock captions
fade after ~700ms; his mouth follows the speech being heard, which outlasts its delivery. Gemini
VAD uses HIGH start/end sensitivity (`550ms` silence, `200ms` prefix padding)
alongside Gemini 4 Live's default proactive audio filtering. Ambient unlocks on the
enter gesture and becomes audible after the toggle. Off-topic asks get a
short in-character redirect back to the site.
