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
- Image: `output: 'standalone'` in `next.config.ts`. Build on `--platform=$BUILDPLATFORM`, because `next build` under QEMU is slow and its output is JavaScript. The final stage is uid 10001, runs `node server.js` in `/app/apps/web` and needs `.next/static` copied beside the standalone output. Next's own image optimizer stays off, because its native library would be for the build machine.
- `web.yaml` sets `HOSTNAME=0.0.0.0` and `PORT=3000`: Kubernetes sets `HOSTNAME` to the pod name, and `server.js` listens on it.
- The Ingress stays in `api.yaml` under its current name, so applying changes it in place.
- `deploy/k8s/README.md` gains web (images, rollout, pinning, public access), and `docs/setup.md` the new public GHCR package and the pending AC-23.
- Focus fix from slice 5's review, added by Sam's go-ahead on 2026-12-25: after a save, focus moves to "Edit" only if it was still in that watch's edit form or nowhere (`document.body`). If the user has moved to any other control, focus stays there. A regression test in `dashboard.test.tsx`, named after AC-16.

**Answers:** web runs in the cluster. No `@hookform/resolvers`: the shared Zod schema runs in the submit handler. Slice 6 may touch more than one spec, so `pnpm slice:size` exits 1; Sam accepted that.

**Risks:** slice 5 is the likeliest to pass the 600-line cap. If it does, stop and propose a split.

## Slices

| #   | State     | Branch                       | PR   |
| --- | --------- | ---------------------------- | ---- |
| 1   | merged    | claude/project-thread-qxr4wu | #100 |
| 2   | merged    | claude/project-thread-qxr4wu | #104 |
| 3   | merged    | claude/project-thread-qxr4wu | #106 |
| 4   | merged    | claude/project-thread-qxr4wu | #109 |
| 5   | merged    | claude/project-thread-arz7y1 | #116 |
| 6   | in review | claude/project-thread-1ndng3 |      |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Every slice is built. No start line.

After slice 6's PR has merged and Sam has deployed it: record AC-23 (date, commands, result) in the spec, set the spec to `implemented`, and remove its row in `docs/setup.md`.

Lessons:

- `network-policies` (#135) denies every connection in the namespace, so a new workload needs its own policy. Web's is in `web.yaml` and lets Traefik reach port 3000. It wasn't in the plan: #135 merged while this slice was in review.
- `auto-deploy` still has to add web: its image tag and rollout wait in `deploy.sh`, its object names (NetworkPolicy included) in `deployer.yaml`, and `apps/web` as a counted path.
- `FROM --platform=…` on a local stage doesn't change its platform, so the web build starts from `node:26-slim` itself.
