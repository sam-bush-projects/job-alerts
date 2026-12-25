---
spec: docs/specs/auth-magic-link.md
---

# auth-magic-link: handoff

## Plan

Approved 2026-12-25 by Sam, together with AC-22: slice 7, one pull request. Answer: IPv6 is counted by /56, not /64. No `planner` run: the spec (AC-22 and Decision 6) holds the whole design. Slices 1 to 6 merged before handoffs existed.

Files in order:

1. `apps/api/src/auth/routes.test.ts` (red): AC-22, through `POST /auth/sign-in` and the in-memory store.
2. `apps/api/src/auth/auth.ts`: the IPv6 prefix length as a named constant beside `MAX_LINKS_PER_IP`, and the comments on the per-IP limit and `requestIp`.
3. `apps/api/src/auth/routes.ts`: pass `normalizeIP(request.ip, <the constant>)` from `@fastify/rate-limit` to `createSignInToken`. `store.ts` counts and locks on `requestIp`, so it doesn't change. No migration.
4. Docs: `deploy/k8s/README.md` (step 3 of "Pass visitor addresses through Traefik" tells the reader to look for their public address; for IPv6 the row now shows its /56 network) and the `src/auth/` line of `apps/api/AGENTS.md`.

| AC    | Proof                                                                                                        |
| ----- | ------------------------------------------------------------------------------------------------------------ |
| AC-22 | `apps/api/src/auth/routes.test.ts`; the count itself on Postgres stays proven by AC-4 in `store.int.test.ts` |

Risks: rows written before the deploy hold full IPv6 addresses, so an IPv6 client's count starts fresh once.

## Slices

| #   | State     | Branch                                 | PR  |
| --- | --------- | -------------------------------------- | --- |
| 1   | merged    | claude/project-thread-24yt83           | #60 |
| 2   | merged    | claude/auth-magic-link-179799544615872 | #65 |
| 3   | merged    | claude/auth-magic-link-3-1798012350    | #66 |
| 4   | merged    | claude/auth-magic-link-4-1798012693    | #70 |
| 5   | merged    | claude/auth-magic-link-5-1798013887    | #71 |
| 6   | merged    | claude/auth-magic-link-3-1798012350    | #66 |
| 7   | in review | claude/project-thread-xprc5s           |     |

## Next session

Start line: None. Slice 7 is the last one.

Read: nothing.

Lessons: none yet.
