---
spec: docs/specs/worker-egress.md
---

# worker-egress: handoff

## Plan

Approved 2026-12-25 by Sam, together with the spec: one pull request with the tests, then the NetworkPolicy, then the README steps. Answers: both defaults (every public TCP port stays open; a human checks the network plugin). No `planner` run: the spec already holds the whole design.

Files in order:

1. `packages/harness/src/worker-egress.test.ts` (new, red): AC-1 to AC-3, parsing the YAML like `deploy.test.ts`. It reads `url-guard.ts` as text, because harness may not import apps.
2. `deploy/k8s/worker-egress.yaml` (new) and its entry in `deploy/k8s/kustomization.yaml`.
3. `deploy/k8s/README.md`: a "Worker egress" section with the plugin check, the probe before and after, apply, worker restart and undo. It must say to run the plugin check before the next `kubectl apply -k`, which now includes the policy, and what to change when Postgres or Redis has other labels or runs outside the namespace.
4. Docs: `docs/specs/page-fetching.md` Decision 11 and the `fetch/` line of `apps/worker/AGENTS.md` point to the policy (the rebinding gap stays for the pod's own node); `docs/setup.md` gets a Deploy row and a Pending live procedures row for AC-4.

| AC               | Proof                                                |
| ---------------- | ---------------------------------------------------- |
| AC-1, AC-2, AC-3 | `packages/harness/src/worker-egress.test.ts`         |
| AC-4             | Manual, on the control node (`deploy/k8s/README.md`) |

Risks: a policy that is not enforced fails silently, so AC-4 probes before and after. Wrong Postgres or Redis labels would cut the worker off; the undo command is in the runbook.

## Slices

| #   | State     | Branch                       | PR  |
| --- | --------- | ---------------------------- | --- |
| 1   | in review | claude/project-thread-uxftif |     |

## Next session

Start line: None. Every slice is built when slice 1 merges.

Read: AC-4 in the spec, and its row under Pending live procedures in `docs/setup.md`.

Lessons: the network plugin on Sam's cluster is still unknown. Record its name with the AC-4 result.
