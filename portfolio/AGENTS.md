# Agent Guide

Scope: the Next.js application under this directory.

## App Rules

- Next.js 16 App Router, React 19, TypeScript 6 strict mode, Tailwind CSS 4, pure CSS `linear()` springs + `components/ui/Presence.tsx` + native WAAPI (`lib/flight.ts`) (no `framer-motion`), Vitest 5.
- Server components by default. Add `"use client"` only for browser state, effects, events, or client-only libraries.
- Use `@/*` imports and `cn()` from `@/lib/utils` for conditional class names.
- Preserve light/dark theme support and mobile behavior. Use `h-[100dvh]` for viewport-height UI.
- Look-and-feel values come from tokens: TS values from `lib/designTokens.ts`, Tailwind utilities from the `@theme` block in `app/globals.css`, theme-dependent values from CSS custom properties. Do not add raw hex, rgba, z-index, or font-stack literals to components.
- `dark:` utilities follow the site theme (`.dark` on `<html>` via next-themes), not the OS setting.

## Canonical Registries (Update Once / Sync Map)

| Surface | Canonical source(s) | Downstream surfaces / sync notes |
|---|---|---|
| **Projects** | `lib/projectSlugs.ts`, `lib/projects.ts` | `/projects`, `/projects/[slug]` (`SEARCH_TITLES`), `/projects/[slug]/opengraph-image`, `app/sitemap.ts`, `/llms.txt`, `lib/projectCatalog.ts` |
| **Engineering Notes** | `content/notes/*.md`, `lib/labNotes.server.ts` | `/notes`, `/notes/[slug]`, `/notes.md`, `llms*.txt`, `loadFacts()` RAG embeddings, `app/sitemap.ts` (`portfolio/.gitignore` unignores `!content/notes/**/*.md`; `lib/notes.server.ts` is for Guestbook/Matrix Notes, not Lab Notes) |
| **Routes** | `lib/navigationPaths.ts`, `lib/actions.ts`, `lib/voiceInvocation.ts`, `lib/voiceClientSnapshot.ts`, `app/sitemap.ts`, tab order in `components/Navigation.tsx` + `lib/pageTurn.ts` | Nav tabs, chat/voice navigation allowlists, page snapshots, sitemap, and `content/facts/site/pages.md` |
| **Site Tools** | `lib/siteTools.ts`, `lib/siteToolDeclarations.ts`, `lib/siteToolExecutor.ts` | Shared Voice + Chat action schemas, validation (`lib/siteToolValidation.ts`), and browser execution |
| **Terminal Commands** | `lib/terminalCommandNames.ts`, `lib/terminalCommands.tsx`, `lib/siteTools.ts`, `lib/chatContext.server.ts` | Terminal parser, voice `run_terminal_command` allowlist, chat grounding, and `content/facts/site/terminal.md` |
| **Animations** | `app/motion.css`, `components/ui/Presence.tsx`, WAAPI `lib/flight.ts` + `lib/fasteners.ts`, page turns `lib/pageTurn.ts` | Reuse the `enter`/`leave` pair before adding keyframes; transforms and opacity only; no `framer-motion`; respect reduced motion. Style rules: `../docs/look-and-feel.md` |
| **Guestbook & Sketches** | `lib/guestbookSketch.ts`, `lib/guestbook.ts`, `lib/notes.server.ts` | `/guestbook` form & wall, `/guestbook/review/[key]`, `/api/guestbook`, `scripts/notes-schema.sql`, quantized vector polyline mini-sketches |
| **Textures, Title & Preloads** | `lib/lookBoot.ts`, `app/look.css`, `scripts/build-textures.py`, `scripts/build-lettering.py` | Pre-paint surface/chalkboard AVIF+WebP preloads, `lib/lookPrefs.ts` defaults, `public/resources/textures/` |

## Commands

- Use the package scripts: `npm run dev`, `npm run build`, `npm run lint`, `npm run typecheck`, `npm run typecheck:native`, `npm test`, and `npm run test:watch`.

## Runtime Content

- `content/facts/**/*.md` and `content/notes/*.md` power chat retrieval, `llms*.txt`, and embeddings.
- `app/*.md` route directories (`about.md`, `projects.md`, `notes.md`, `index.md`, `resume.md`) serve public markdown routes.
- `lib/facts.embeddings.json` is committed fallback data, not generated bloat to delete casually.

## Validation

- Run `npm run lint` for app code changes.
- Run `npm test` for logic, API, retrieval, command, or agent/test guidance changes.
- Use `$env:SKIP_EMBEDDINGS_BUILD='1'; npm run build` when validating deploy builds without embedding credentials on PowerShell.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
