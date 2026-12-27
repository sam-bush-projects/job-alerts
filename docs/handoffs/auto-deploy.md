---
spec: docs/specs/auto-deploy.md
---

# auto-deploy: handoff

## Plan

Approved 2026-12-25 by Sam. Answers: the spec's first slice is split into three (slices 1 to 3), this docs PR comes first, one click per deploy, and `pnpm slice:size` may exit 1 for slices 1 and 3 because they correct several specs. That doesn't cover going over 600 lines.

Automated tests are unit tier, in `packages/harness/src/auto-deploy.test.ts` (new), except AC-11 in `packages/harness/src/hooks.test.ts`. AC-5, AC-8 and AC-10 are manual, with rows in `docs/setup.md`. No schema change, new npm dependency or shared invariant.

### Slice 1 (AC-3), files in order

1. `auto-deploy.test.ts` (red): a temp SHA-256 repo with a copy of `deploy/k8s`, real `git`, and stand-ins for `kubectl`, `curl` and `sleep` on `PATH` that record arguments and stdin.
   - The order, with all reads before the delete. One rollout per Deployment that the Kustomization renders. The overlay's image names equal the rendered images, all at `HEAD`.
   - A table where each call fails in turn: exit 1 and no later call. The refusals in AC-3. The stand-in's migration log never appears in the output.
   - `kubectl` isn't available in tests, so they parse the files the Kustomization lists, and assert that it has only `resources` with plain files.
   - One helper says which call is the wait, because slice 6 replaces `kubectl wait` with polling.
2. `network-policies.test.ts` (red, by `test-writer`): "Network policies" in the runbook and AC-5 of that spec no longer apply `jobs/migrate.yaml` as it is, but create the Job from the worker Deployment's current image. The undo command changes in slice 3.
3. `deploy/k8s/deploy.sh` (new, executable), about 85 lines:
   - Refuse uncommitted changes under `deploy/k8s`. Read each Deployment by name (the Role can't list without a name) and compare its tag with `git merge-base --is-ancestor`. A Deployment that doesn't exist yet is no reason to stop.
   - Deleting the Job includes waiting for its pod: `kubectl delete job … --ignore-not-found --cascade=foreground --timeout=60s`.
   - `kubectl create` with the image replaced, `kubectl wait` for 270 seconds, an overlay in a temp directory under `deploy/` with a relative path and quoted tags, `rollout status` per Deployment, then `/healthz`. Count tries, not clock time, because `sleep` is a stand-in.
4. `deploy/k8s/README.md`: "Roll out a new image" becomes "Deploy a version", with its links. The "Web" section uses `deploy.sh` too. The missing-variable check uses `scale --replicas=2`. "First deploy" keeps its two `kubectl apply` commands (`deploy.test.ts` AC-9).
5. `network-policies` (AC-5 commands), `watch-dashboard` AC-23 and its row in `docs/setup.md`, `packages/harness/AGENTS.md`, this file.

### Slice 2 (AC-2, AC-11), files in order

1. Tests (red). AC-2 builds the expected Role from the spec's table and the names the Kustomization renders. AC-11 gets its own `describe('auto-deploy')` and covers `-X`, field flags, `--input`, `-eproduction`, `--env=production`, sub-paths and reads.
2. `deploy/k8s/deployer.yaml` (new). Web's Deployment, Service, PodDisruptionBudget and NetworkPolicy are named `job-alerts-web`. The Ingress is `job-alerts-api`.
3. `namespace.yaml`, `kustomization.yaml`, `worker.yaml`.
4. `.claude/hooks/guard-merge.ts`: a "does this call write" helper, the path rules, the `gh secret` and `gh variable` rule, and the GraphQL names.
5. `AGENTS.md` Boundaries and the `guard-merge` line (about 240 bytes free under its limit, and slice 3 needs about 20), `.claude/rules/hooks.md`, `packages/harness/AGENTS.md`, the runbook's "CI access" with every setup command, `docs/setup.md`.

### Slice 3 (AC-1, AC-5), files in order

1. Tests (red): AC-1, `guardrails.test.ts` AC-4 (the deploy secrets, in `images.yml` only), and the two-step undo in `network-policies.test.ts`.
2. `images.yml`: the concurrency groups and the `deploy` job. Tailscale action v4.4.0 is commit `064b10558093f38325e838ddea35486bdc6b1d5c`; inputs `oauth-client-id`, `audience`, `tags` (OIDC since 2026-12-26, asked by Sam; first built with an OAuth client secret).
3. The runbook (approve, emergency undo, policy undo) and every other text the spec's Scope lists.

### Slice 4 (AC-6, AC-7)

Detailed 2026-12-26, before the build. First planned together with slice 6, and split because it passed 400 lines.

1. `auto-deploy.test.ts` (red): `.github/scripts/deploy-needed.sh` in a temp SHA-256 repo with a `gh` stand-in that answers with GitHub's JSON (real `jq`). The answer is `needed=true` or `needed=false` in `$GITHUB_OUTPUT`; the script exits 0 in every case. The counted paths are compared with the `Dockerfile`'s `COPY` sources and the apps in the Kustomization.
2. `deploy-needed.sh` (new, executable). It takes the newest deployment by `created_at`, then `id`, and counts commits with `git log --full-history <deployed>..HEAD -- <paths>`, so a change and its revert both count. Any error means `needed=true`, because a failed `changed` job would skip `deploy`.
3. `images.yml`: job `changed` (push to `main` only). `deploy` needs `[changed, publish]` and runs unless `needed` is `'false'`.
4. The runbook ("Deploy a version"), `docs/specs/README.md`, `packages/harness/AGENTS.md`, this file.

### Slice 5 (AC-9, AC-10)

Tests, then `deploy/k8s/data/`, copied from the file on the control node. Sam supplies it without passwords. The same pull request can change `--timeout=5m` to `270s` in AC-5 of `network-policies`: since slice 6 the Job ends at 300 seconds and its log goes with it.

### Slice 6 (AC-4, AC-8)

Built with slice 4, then split off. Applied to `main` from a patch on 2026-12-27, with the checks and both reviews run again.

- **Clock.** `deploy.sh` reads the time only from `date +%s`. In the tests, a `date` stand-in prints a number that `sleep` and slow calls advance, so every limit is tested without real waiting.
- **Migration.** Polled every 5 seconds with `kubectl get job`, up to 270 seconds. A failed read stops the deploy, like every other failed call. `jobs/migrate.yaml` gets `activeDeadlineSeconds: 300`.
- **Rollouts** share one budget of 300 seconds, never `0s`, which kubectl reads as no limit. **`/healthz`** stops at 60 seconds in total; 12 hanging tries take 115 seconds now.
- **AC-8:** a runbook section, and a row in `docs/setup.md`.
- The last `/healthz` try starts at 55 seconds at most, so the check ends within 60.

### Risks

- The tests use stand-ins, so Sam's first run of `deploy.sh` on the control node is the first real proof. (Done 2026-12-26: it deployed 6bda464, with his own cluster access, not the limited CI access.)
- The time limits add up to 690 seconds, within the job's 15 minutes.
- If slice 3 merges before the human setup, GitHub creates `production` without a reviewer.
- Every slice changes `packages/harness/`, so the agent can't queue its PR unless Sam asks.

## Slices

| #   | State       | Branch                       | PR  |
| --- | ----------- | ---------------------------- | --- |
| 1   | merged      | claude/project-thread-36gsp8 | 146 |
| 2   | merged      | claude/project-thread-fs8v1u | 158 |
| 3   | merged      | claude/project-thread-n1tboe | 172 |
| 4   | merged      | claude/project-thread-njuzlo | 212 |
| 5   | not started |                              |     |
| 6   | in review   | claude/project-thread-uouyem |     |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: `Build slice 5 of docs/specs/auto-deploy.md`, in a new session, after slice 6's pull request has merged. It needs Sam's yes to correcting one line of `network-policies` in the same pull request, and the manifest from the control node, without passwords.

What is left of AC-5 is in the spec's Results. AC-8 is a live check for Sam after slice 6 merges (`docs/setup.md`).

Read: the spec, this file, `deploy/k8s/deploy.sh` and `packages/harness/src/auto-deploy.test.ts`.

Lessons:

- `kubectl wait`, `delete` and `rollout status` select a named object with a `metadata.name` field selector, so a Role with `resourceNames` allows them (checked in the kubectl source).
- The real `kubectl kustomize` v1.38 builds the overlay that `deploy.sh` writes. `dl.k8s.io` is reachable from the cloud environment.
- Tests run with Node 26 only: with another version, two hook tests fail because `run.sh` finds no Node.
- Every slice runs near the size cap once docs count. Slice 1's tests are two thirds of it.
- `AGENTS.md` has almost no bytes free under its limit.
- When `guard-merge` is loaded, a `gh api` call whose text names one of the three GraphQL mutations is denied, also in a PR body: write the body to a file and pass it with `--input`.
- The Role and steps 1 to 3 of "CI access" were tried on a throwaway v1.38 API server with etcd and the controller manager (binaries from `dl.k8s.io` and etcd's GitHub releases, no nodes). Every kind of `kubectl` call in `deploy.sh` was allowed with the CI kubeconfig.
- Slice 3 is the first here that ran `refactorer` (2026-12-26). It found nothing to change.
- The AC-1 tests evaluate the `if:` and `concurrency:` expressions with a small evaluator in `auto-deploy.test.ts`. It knows no `always()`. Since slice 4 it reads whole property paths, such as `needs.changed.outputs.needed`.
- The Tailscale action already passes `--accept-routes`. Repeating it in `args` fails (Portfolio's first deploy).
- PR 172 merged before the human setup, so the first deploy jobs ran without approval and failed at the Tailscale step. GitHub created `production` without a reviewer.
- `k8s.samuelbush.me` has no public DNS record, so the first deploy that got past the Tailscale login (run 51996358786, attempt 1) failed at the lookup. The CI kubeconfig uses the address 192.168.86.200 with `tls-server-name`.
- The Tailscale identity needs the scope `auth_keys`. With `oauth_keys` the login works, but `tailscale up` fails with `404 not found`.
- Cloudflare's Bot Fight Mode blocked the runner's `/healthz` check, so run 51998765290 was red although the new version ran. It is off for the zone now, and WAF rules can't skip it on the free plan.
- `worker-egress.test.ts` and `network-policies.test.ts` require both policy files in the Kustomization, and the Role must match it, so a pull request that undoes a policy must change its test and `deployer.yaml` too.
- A deployment that a newer one replaces while it waits ends as `error` on GitHub, and a new one can have no status for a moment (read from the API, 2026-12-26). `deploy-needed.sh` counts both as not succeeded.
- If the `changed` job itself fails, for example at the checkout, `deploy` is skipped and the run is red. The commit has no deployment then, so the next merge still counts it.
