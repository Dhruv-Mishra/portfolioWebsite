# Agent Guide

Scope: App Router pages, layouts, metadata, and API routes.

## Routes

- Keep server components as the default for pages and layouts.
- Public routes include `/notes`, `/notes/[slug]`, and `/projects/[slug]` (both with a static `opengraph-image` from `lib/ogCard.tsx`), plus markdown route directories (`about.md`, `projects.md`, `notes.md`, `index.md`, `resume.md`, and `llms.txt` variants).
- Update sitemap, metadata, machine-readable routes, and the route registries in `portfolio/AGENTS.md` together when public URL behavior changes.

## API Routes

- Keep secrets server-only. Never expose provider keys or GitHub tokens to client components.
- Preserve origin, rate-limit, and validation behavior around chat, guestbook, feedback, notes, and TTS endpoints.
- Prefer structured request parsing and typed response helpers over ad hoc string handling.

## Validation

- Run `npm run lint` after route changes.
- Run targeted tests with `npx vitest run lib/__tests__/<file> -t "<name>"` when route behavior depends on shared server logic.