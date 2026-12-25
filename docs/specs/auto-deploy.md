---
status: draft # draft | approved | implemented | superseded
phase: MVP # Foundations | MVP | v1 | Mobile and polish | Later
packages: [harness, db]
---

# Automatic deploys

## Problem

A merge to `main` publishes new images, but Sam must run the migration Job and the rollout by hand on the cluster. The Postgres and Redis manifests exist only as a file on the control node, so the cluster can't be rebuilt from the repo. Sam asked on 2026-12-25 for deploys after each merge, like the Portfolio site, and for that setup to be saved here. This extends the plan's Hosting row (`job-notification-app-project-plan.md`), and replaces "applying stays a human step" in `kubernetes-deploy`.

## Scope

**In:**

- A `deploy` job in `.github/workflows/images.yml` that runs on pushes to `main`, after both images are published.
- `deploy/k8s/deploy.sh`, which the job runs: migrate, apply, wait, check. A human can run the same script on the control node.
- `deploy/k8s/deployer.yaml`: a ServiceAccount for CI that can change only what a deploy needs, in namespace `job-alerts` only.
- `deploy/k8s/data/`: the Postgres and Redis manifests that run on the cluster today, applied by a human.
- Runbook changes in `deploy/k8s/README.md` and rows in `docs/setup.md`.

**Out (and where it goes instead):**

- Database backups: a later spec. Today the data is on one node's disk, and deleting the volume claim deletes it.
- Deploying `apps/web`: `watch-dashboard` slice 6. It adds its Deployment and Service names to `deployer.yaml` and its paths to the skip rule.
- Automatic rollback: not planned. A failed rollout leaves the old pods running (see Behaviour).
- Undoing a migration: not planned. Fix it with a new migration.
- Creating or changing the app's Secrets from CI: not planned. They stay a human step, so CI holds no Resend key or database password.
- Argo CD or Flux: not planned.

## Behaviour

**When it runs.** The `deploy` job needs both `publish` jobs, runs only on `push` to `main`, and uses the GitHub environment `production`, which only `main` may use. A deploy already running is never cancelled. If several merges wait, only the newest deploys.

**Reaching the cluster.** As in the Portfolio repository: the job joins the tailnet with `tailscale/github-action` as `tag:ci`, then uses a kubeconfig for `https://k8s.samuelbush.me:6443`. The secrets are `TS_OAUTH_CLIENT_ID`, `TS_OAUTH_SECRET` and `KUBECONFIG`, stored in the `production` environment. The Tailscale action is pinned to a full commit SHA, because it runs next to the cluster credentials. The kubeconfig file is removed at the end, also after a failure.

**Skipping.** Most merges here change only docs or tests. `deploy.sh` reads the image tags that the API and worker Deployments run now. If both are the same commit and nothing that reaches an image or a manifest changed since that commit, it prints `nothing to deploy` and exits 0. Comparing with what runs, and not with the previous merge, means a failed or skipped deploy is caught up by the next one. The paths that count are `Dockerfile`, `.dockerignore`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `apps/api`, `apps/worker`, `packages/db`, `packages/shared` and `deploy/k8s`, without `*.md`, `*.test.ts`, `deploy/k8s/data/` and `deployer.yaml`. A tag that is not a known commit, such as `main`, always deploys.

**Steps.** `deploy.sh <commit>` stops at the first failure:

1. Delete the old migration Job, and run it again from the worker image of this commit. With no new migration it changes nothing. It must complete within 5 minutes. A failed Job stops the deploy at once and prints its log.
2. Apply the Kustomization with both images set to this commit.
3. Wait up to 180 seconds for each rollout.
4. Request `https://jobs.samuelbush.me/healthz` until it answers 200, for up to 60 seconds.

**Failure.** Each Deployment has 2 replicas and replaces a pod only when the new one is ready. If a new version can't start, the old pods keep serving and the job goes red. The worker has no probe, so its Deployment gets `minReadySeconds: 15`: a worker that exits at startup never counts as ready.

**Migrations.** A migration now runs without a second human step. The human review stays where it is enforced: `migration-review` fails the pull request until a human adds the label. The old pods run against the new schema during a rollout, and after a failed one, so a migration must work with the previous release. That rule goes in `packages/db/AGENTS.md`.

**What CI may do.** The Role names each object, so CI can't touch Postgres, Redis, their volumes, Secrets or other namespaces directly:

| Objects                                                                         | Verbs                                        |
| ------------------------------------------------------------------------------- | -------------------------------------------- |
| Deployments, Services, Ingress, PodDisruptionBudgets and NetworkPolicy, by name | get, patch, and list and watch (Deployments) |
| Job `job-alerts-migrate`                                                        | get, list, watch, patch, delete              |
| Jobs (Kubernetes can't limit `create` by name)                                  | create                                       |
| Pods and their logs                                                             | get, list                                    |

A new kind or name in the Kustomization fails with `Forbidden` until a human applies an updated `deployer.yaml`. `namespace.yaml` leaves the Kustomization, because CI can't manage namespaces. The runbook already applies it on its own.

This limits accidents, not a determined attacker. Whoever can create a Job or change a Deployment can run any image with the `job-alerts` Secret, so a leaked `KUBECONFIG` exposes the app's keys and data. Agents may queue their own pull requests in this repository, so a merged agent change reaches the cluster without a person looking at it first, unless open question 1 is answered otherwise.

**Postgres and Redis.** `deploy/k8s/data/` holds its own Kustomization with the manifests from the first deploy, unchanged: names `postgres` and `redis`, labels `app: postgres` and `app: redis` (which `worker-egress` selects), the two volume claims, and passwords from Secret `data-auth`. The deploy job never applies it, so no merge can restart or change the database. The runbook gains the script that creates the passwords and settings.

## Acceptance criteria

Test file: `packages/harness/src/auto-deploy.test.ts`. Tests of `deploy.sh` run it with a stand-in `kubectl` and `curl` that record each call.

- **AC-1:** Given `images.yml`, when it is parsed, then `deploy` runs only on `push` to `main`, needs `publish`, has environment `production`, `timeout-minutes: 15` and only `contents: read`, pins the Tailscale action to a 40-character commit SHA, and removes the kubeconfig in an `if: always()` step. No other job references the environment or its three secrets, and no `run:` line contains `${{ secrets.`.
- **AC-2:** Given `deploy/k8s/deployer.yaml`, when it is parsed, then it has one ServiceAccount, one Role and one RoleBinding in namespace `job-alerts`, no cluster-wide role and no wildcard. Every object the Kustomization renders is covered by name with `get` and `patch`. No rule covers Secrets, volume claims or namespaces, and none names `postgres` or `redis`.
- **AC-3:** Given a commit to deploy, when `deploy.sh` runs and every step succeeds, then the calls are, in order: delete the migration Job, create it with the worker image of that commit, wait for it, apply the Kustomization with both images at that commit, wait for both rollouts, request `/healthz`. The script exits 0.
- **AC-4:** Given the migration Job fails, or doesn't complete within 5 minutes, when `deploy.sh` runs, then it prints the Job's log, exits 1 and never applies the Kustomization. Given a rollout times out or `/healthz` doesn't return 200 within 60 seconds, then it exits 1 and names the step that failed.
- **AC-5:** Given the human setup below is done, when a pull request that changes the API or worker merges, then the `deploy` job is green, both Deployments run images tagged with the merge commit, and `https://jobs.samuelbush.me/healthz` returns 200. Manual: the job log, and `kubectl -n job-alerts get deploy -o wide`.
- **AC-6:** Given both Deployments run commit A, when `deploy.sh` runs for commit B, then it makes no change and prints `nothing to deploy` if only docs, tests or `deploy/k8s/data/` changed between them, and deploys if a file under a counted path changed, if the two Deployments run different commits, or if a tag is `main` or an unknown commit.
- **AC-7:** Given `deploy/k8s/worker.yaml`, when it is parsed, then it has `minReadySeconds: 15`.
- **AC-8:** Given the deployed app, when a human runs the command in the runbook that sets the worker to an image tag that doesn't exist, then `kubectl rollout status` times out, the old worker pods stay Running and `/healthz` returns 200. Running `deploy.sh` again restores the worker. Manual, with commands in `deploy/k8s/README.md`.
- **AC-9:** Given `deploy/k8s/data/`, when it is parsed, then it has one Deployment (1 replica, strategy `Recreate`), Service and volume claim each for Postgres (`postgres:18-alpine`, data at `/var/lib/postgresql`) and Redis (`redis:8-alpine`, `--maxmemory-policy noeviction`, `--appendonly yes`, a password). Passwords come only from Secret `data-auth`, the pod labels match the `worker-egress` rules, and the main Kustomization doesn't include it.
- **AC-10:** Given the cluster as it runs today, when a human runs `kubectl diff -k deploy/k8s/data`, then it prints nothing and exits 0, so saving the manifests changes nothing on the cluster. Manual.

## Human setup

Done by Sam before slice 1 merges, or the first `deploy` job fails. Exact commands come with that pull request.

1. Apply `deploy/k8s/deployer.yaml` from the control node, and build a kubeconfig from the ServiceAccount's token.
2. Create a Tailscale OAuth client for `tag:ci`. The tag and its access to the API server exist already, from Portfolio.
3. Create the GitHub environment `production` in this repository, limited to `main`, with the three secrets.

## Slices

| #   | ACs                          | What ships                                                                                                | Est. core lines |
| --- | ---------------------------- | --------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: a merge to `main` migrates, rolls out and checks the new version, with CI's own access. | 380             |
| 2   | AC-6, AC-7, AC-8             | Deploys that change nothing are skipped, and a version that can't start leaves the old one running.       | 200             |
| 3   | AC-9, AC-10                  | The Postgres and Redis manifests in the repo, with their runbook section.                                 | 280             |

## Open questions

- [ ] 1. Should a person approve each deploy? Default: no, every merge deploys, as Sam asked. The alternative is Sam as required reviewer on the `production` environment: one click in GitHub per deploy, and nothing reaches the cluster without it. It would need its own workflow, so that a waiting deploy doesn't hold up publishing images.
- [ ] 2. Should migrations run automatically? Default: yes, because each one was already reviewed by a human before the merge. The alternative is to stop the deploy when a migration is pending, and wait for a human to run the Job.
- [ ] 3. Should CI also apply Postgres and Redis changes, as Portfolio does? Default: no. Portfolio's database is rebuilt from git at each start, but this one holds users and watches that exist nowhere else.

## Dependencies

- `kubernetes-deploy` (implemented): the manifests, images and runbook this builds on. Its "applying stays a human step" and its Out item on Postgres and Redis are replaced by this spec.
- `worker-egress` (implemented): its policy selects the Postgres and Redis labels, and is one of the objects CI may patch.
- `guardrails` (implemented): `migration-review` becomes the only human check on a migration.
- `watch-dashboard` (approved): slice 6 adds the web image to the deploy.
