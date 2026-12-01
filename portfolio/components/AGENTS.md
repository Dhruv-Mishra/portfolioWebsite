# Agent Guide

Scope: React UI components.

## Component Rules

- Components are PascalCase functional components.
- Add `"use client"` only when a component needs hooks, event handlers, browser APIs, or client-only libraries.
- Use `cn()` for conditional class names and existing Tailwind/CSS variable patterns for styling.
- Use tokens instead of literals: `Z_INDEX`, `ANIMATION_TOKENS`, `PAPER_PALETTE`, `MATRIX_COLORS`, and `FONT_STACKS` from `lib/designTokens.ts`; `bg-paper-*` and `shadow-sticker` utilities from `@theme`. Repeated class strings belong in one constant.
- Read viewport and pointer capability through `hooks/useMediaQuery.ts` (`useIsMobile`, `useDesktopOnly`, `MOBILE_QUERY`, `FINE_POINTER_QUERY`), not ad-hoc `matchMedia` effects.
- Animations use `components/ui/Presence.tsx`, CSS `linear()` springs (`app/globals.css`), and native WAAPI (`lib/flight.ts`). Do not add `framer-motion` or `components/motion/`.
- Key interactive primitives: `ui/AskAiButton.tsx` (contextual `/chat` handoff), `ArchOutput.tsx` (terminal live topology card), `SketchbookDoodleOverlay.tsx` (lazy chalk/pen doodle mode), and `SketchbookDecorClient.tsx` (client-only viewport-filtered margin doodles).
- Keep accessibility intact: semantic controls, keyboard behavior, visible focus states, labels, and reduced-motion-safe animation choices.

## Design Rules

- Preserve the sketchbook aesthetic without exposing hidden interactions in visible helper text.
- Support light and dark themes for new UI.
- Check mobile layouts for text wrapping, touch targets, and `100dvh` behavior.

## Validation

- Run `npm run lint` for component changes.
- Add or update tests only when behavior is shared, stateful, or likely to regress.