---
spec: docs/specs/network-policies.md
---

# network-policies: handoff

## Plan

Approved 2026-12-25 by Sam, together with the spec: one pull request, stacked on PR 134 (`worker-egress`). Answers: all three defaults. No `planner` run: the spec already holds the whole design.

Files in order:

1. `packages/harness/src/network-policies.test.ts` (new, red): AC-1 to AC-3, parsing the YAML like `worker-egress.test.ts`.
2. `deploy/k8s/network-policies.yaml` (new): `job-alerts-api`, `job-alerts-postgres`, `job-alerts-redis`, `job-alerts-migrate`, then `default-deny` last. Add it to `deploy/k8s/kustomization.yaml`.
3. `deploy/k8s/README.md`: a "Network policies" section after "Worker egress": check labels and that Traefik is on the pod network, probe (AC-4), apply, probe again, AC-5, undo. "First deploy" and "Roll out a new image" must say that `kubectl apply -k` now includes these policies. Throwaway pods in the namespace lose the network.
4. Docs: the Out item in `docs/specs/worker-egress.md` points to this spec; `packages/harness/AGENTS.md` lists the spec and test; `docs/setup.md` gets a Deploy row and Pending live procedures rows for AC-4 and AC-5.

| AC               | Proof                                                |
| ---------------- | ---------------------------------------------------- |
| AC-1, AC-2, AC-3 | `packages/harness/src/network-policies.test.ts`      |
| AC-4, AC-5       | Manual, on the control node (`deploy/k8s/README.md`) |

Risks: a wrong Traefik, Postgres or Redis label takes the API down, so the runbook checks labels first and gives the undo command.

## Slices

| #   | State     | Branch                  | PR  |
| --- | --------- | ----------------------- | --- |
| 1   | in review | claude/network-policies |     |

## Next session

Start line: None. Every slice is built when slice 1 merges.

Read: AC-4 and AC-5 in the spec, and their rows under Pending live procedures in `docs/setup.md`.

Lessons: Sam's cluster runs Cilium, which enforces NetworkPolicy. By default its `ipBlock` rules don't match pods or nodes, so flows inside the cluster need label selectors.
