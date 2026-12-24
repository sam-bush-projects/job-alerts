---
spec: docs/specs/watch-dashboard.md
---

# watch-dashboard: handoff

## Plan

Approved 2026-12-23 by Sam, before handoffs existed. Slices 1 to 3 were built from it.

**Slice 4** (AC-12 to AC-15, AC-26): the add form, `applyToList`, the keyword helpers and `components/field.tsx`.

**Slice 5** (AC-16 to AC-19, AC-25), estimated 380 lines. Tests in `dashboard.test.tsx`; the spec names any other file.

- `api-client.ts`: change and delete a watch, `PATCH` and `DELETE /watches/:id`.
- Edit form, pause and resume, and delete with an in-page confirmation, on each list item.
- Reuse `applyToList`, `parseKeywords`, `keywordsError` and `Field`, and `useMutation` so that the 401 rule in `providers.tsx` applies.

**Slice 6** (AC-20 to AC-23), estimated 260 lines. Tests in `packages/harness/src/deploy.test.ts`.

- `web` stage in the `Dockerfile`, `images.yml`, `deploy/k8s/web.yaml`, the PodDisruptionBudget and the Ingress paths.
- Update the wording in `watch-management` and `kubernetes-deploy`, and the plan's Hosting row, as the spec says.

**Answers:** web runs in the cluster. No `@hookform/resolvers`: the shared Zod schema runs in the submit handler. Slice 6 may touch more than one spec, so `pnpm slice:size` exits 1; Sam accepted that.

**Risks:** slice 5 is the likeliest to pass the 600-line cap. If it does, stop and propose a split.

## Slices

| #   | State       | Branch                       | PR   |
| --- | ----------- | ---------------------------- | ---- |
| 1   | merged      | claude/project-thread-qxr4wu | #100 |
| 2   | merged      | claude/project-thread-qxr4wu | #104 |
| 3   | merged      | claude/project-thread-qxr4wu | #106 |
| 4   | in review   | claude/project-thread-qxr4wu |      |
| 5   | not started |                              |      |
| 6   | not started |                              |      |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: `Build slice 5 of docs/specs/watch-dashboard.md`, in a new session, once slice 4's PR has merged.

Read: the spec (Dashboard section, AC-16 to AC-19 and AC-25), this file, `apps/web/AGENTS.md` and `apps/web/src/dashboard/`.

Lessons:

- Tests count towards the size and take about two thirds of a slice. Ask the `test-writer` for tables and reused helpers.
- The dashboard has one `role="status"` element, and tests rely on that. Send new messages through it.
- A busy button gets `aria-disabled` and ignores presses. `disabled` makes Chromium drop the keyboard focus.
- Include and Exclude are the first two `dd`s of a list item: an AC-2 test reads them by position.
