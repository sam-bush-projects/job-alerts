# apps/web — AGENTS.md

Next.js dashboard, mobile-first. Users sign in, manage watches and keywords, and see watch health.

Package: `@job-alerts/web`. Root rules in `/AGENTS.md` still apply.

## Commands

```bash
pnpm --filter @job-alerts/web dev
pnpm --filter @job-alerts/web test       # Vitest component/unit tests
pnpm test:e2e                            # Playwright (from root)
```

## Map

- `next.config.ts`: a function of Next's phase. Only development rewrites `/auth`, `/watches`, `/unsubscribe` and `/healthz` to the API on port 3001, so pages must not use those prefixes. The build is `standalone`, with image optimization off, for the `web` stage of the root `Dockerfile`.
- `src/app/`: `layout.tsx`, `page.tsx` (`/`), `sign-in/page.tsx` (`/sign-in`, with a short introduction above the form), `privacy/page.tsx` (`/privacy`, static and public: a change to what is stored updates its text and date in the same PR; spec: `docs/specs/launch-pages.md`), `providers.tsx` (the TanStack Query client, its defaults and the one 401 rule: drop the loaded data and open `/sign-in`), `globals.css` (Tailwind and the theme tokens).
- `src/api-client.ts`: requests to the API by relative URL, parsed with the shared schemas. `ApiError` carries the status.
- `src/dashboard/dashboard.tsx`: the watch list with its loading, error and empty states, and each watch's edit, pause and delete buttons, reloaded every 60 seconds while the tab is visible (spec: `docs/specs/watch-dashboard.md`). `add-watch-form.tsx` adds a watch (a single-job link is refused, and a filtered job-list link gets a note on its watch; spec: `docs/specs/platform-feeds.md`); `edit-watch-form.tsx` edits a watch's keywords; `keywords.ts` reads keyword fields; `watch-list.ts` (`applyToList`) is the one way to put a change the API accepted into the loaded list. `watch-status.tsx` (state label, help text, times and job count), `sign-out-button.tsx` and `delete-account.tsx` ("Delete account", which asks first; spec: `docs/specs/launch-pages.md`) beside it.
- `src/sign-in/sign-in-form.tsx`: the email form and its "Check your email" state.
- `src/components/field.tsx`: a labelled input with its hint and error.
- `src/components/ui/`: shadcn/ui components, trimmed to the variants in use.

## Conventions

- Talk to `apps/api` over HTTP only. Never import from `packages/db` and never touch Redis.
- Use TanStack Query for server state, and React Hook Form with the shared Zod schemas for forms.
- Build UI from Tailwind and shadcn/ui. Add a shadcn component before writing a custom one.
- Default to Server Components. Add `"use client"` only where interactivity needs it.
- Design for mobile widths first. Inputs must be keyboard- and screen-reader-accessible.
- Use no PWA, push or Serwist work until the Mobile and polish phase.

## Testing

- Use Vitest for component logic. Playwright covers focused end-to-end flows only (sign-in, add watch, pause/delete), with the API mocked or seeded. E2E tests live in the root `e2e/` folder as `*.e2e.ts` and run in desktop and mobile Chromium. See `docs/testing.md`.

## Done also means

- The new UI has been checked at a narrow mobile viewport.
