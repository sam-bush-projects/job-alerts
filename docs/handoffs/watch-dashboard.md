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
- Leftovers from slice 4: a stale "Added <url>." goes when that watch is deleted; a 401 on a change sends no extra `GET /watches`. Left for its own PR, because of the cap: `urlError` in `add-watch-form.tsx` treats any custom schema issue as a username or password.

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
| 4   | merged      | claude/project-thread-qxr4wu | #109 |
| 5   | in review   | claude/project-thread-arz7y1 |      |
| 6   | not started |                              |      |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: `Build slice 6 of docs/specs/watch-dashboard.md`, in a new session, once slice 5's PR has merged.

Read: the spec (One host for web and API, AC-20 to AC-23, and Dependencies for the `kubernetes-deploy` wording), this file, `docs/specs/kubernetes-deploy.md`, `deploy/k8s/` and `packages/harness/src/deploy.test.ts`.

Lessons:

- Tests count towards the size and take about half of a slice. Ask the `test-writer` for tables and reused helpers.
- Moving existing code to a new file counts twice. Slice 5 kept `WatchItem` in `dashboard.tsx` to stay under the cap.
- The web image needs no secret and no API address: the browser calls the API with relative URLs.
