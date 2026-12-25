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
- `deploy/k8s/namespace.yaml` gains the Pod Security label `enforce: baseline`, and `worker.yaml` gains `minReadySeconds`.
- Runbook changes in `deploy/k8s/README.md` and rows in `docs/setup.md`.
- A change to the `guardrails` spec, in slice 1: its AC-4 and test let workflows use only `GITHUB_TOKEN` and `CLAUDE_CODE_OAUTH_TOKEN`. They will also allow the three deploy secrets, in `images.yml` only, and its text "There is no production yet" goes.
- Texts this makes false, in slice 1: "applying is a human step" in `AGENTS.md`, `deploy/k8s/README.md` and `deploy/k8s/jobs/migrate.yaml`; "nothing here touches the cluster" in `images.yml`; the migration rules in `packages/db/AGENTS.md` (see Migrations); the runbook section "Roll out a new image"; the Out item and the Migrations paragraph of `kubernetes-deploy`; and the `kubectl apply -k` step in `watch-dashboard` AC-23.

**Out (and where it goes instead):**

- Database backups: a later spec. Today the data is on one node's disk, and deleting the volume claim deletes it.
- Deploying `apps/web`: `watch-dashboard` slice 6. It adds the names of its Deployment, Service and PodDisruptionBudget to `deployer.yaml` and its paths to the skip rule.
- Automatic rollback: not planned. A failed rollout leaves the old pods running (see Behaviour).
- Undoing a migration: not planned. Fix it with a new migration.
- Creating or changing the app's Secrets from CI: not planned. They stay a human step, so CI holds no Resend key or database password.
- Argo CD or Flux: not planned.

## Behaviour

**When it runs.** The `deploy` job needs both `publish` jobs, runs only on `push` to `main`, and uses the GitHub environment `production`, which only `main` may use. A deploy already running is never cancelled. If several merges wait, only the newest deploys.

**Reaching the cluster.** As in the Portfolio repository: the job joins the tailnet with `tailscale/github-action` as `tag:ci`, then uses a kubeconfig for `https://k8s.samuelbush.me:6443`. The secrets are `TS_OAUTH_CLIENT_ID`, `TS_OAUTH_SECRET` and `KUBECONFIG`, stored in the `production` environment. The Tailscale action is pinned to a full commit SHA, because it runs next to the cluster credentials. The kubeconfig file is removed at the end, also after a failure.

**Skipping.** Most merges here change only docs or tests. After a deploy passes its last check, `deploy.sh` records the commit in the annotation `job-alerts/deployed-commit` on the API Deployment. The next run prints `nothing to deploy` and exits 0 only if that commit is also the image tag of both Deployments, and nothing that reaches an image or a manifest changed since. So a deploy that failed or was skipped is caught up by the next run, and never reported as done. The paths that count are `Dockerfile`, `.dockerignore`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `apps/api`, `apps/worker`, `packages/db`, `packages/shared` and `deploy/k8s`, without `*.md`, `*.test.ts`, `deploy/k8s/data/` and `deployer.yaml`. The job checks out the full history, because the comparison needs the older commit.

**Only the newest commit deploys.** If the checked-out commit is not the newest on `main`, `deploy.sh` prints `not the newest commit on main`, changes nothing and exits 0. So re-running an old job can't put an old version back. To go back, revert the change on `main`. In an emergency a human runs `kubectl rollout undo`, which lasts until the next deploy.

**Steps.** `deploy.sh` deploys the commit that is checked out. It refuses to run if a file under `deploy/k8s` has uncommitted changes, so manifests and images always match. It stops at the first failure:

1. Delete the old migration Job and wait until its pod is gone, then run it again from the worker image of this commit. With no new migration it changes nothing. It must complete within 270 seconds. The Job's own `activeDeadlineSeconds: 300` ends it soon after, so two migrations never run side by side. A failed Job stops the deploy at once. The script prints the pod's status and the command that shows the log, but not the log itself: this repository's Actions logs are public, and a database error can contain an email address.
2. Apply the Kustomization with both images set to this commit, through a temporary overlay as in Portfolio. This needs only `kubectl`.
3. Wait up to 180 seconds for each rollout.
4. Request `https://jobs.samuelbush.me/healthz` until it answers 200, for up to 60 seconds.
5. Record the commit (see Skipping).

**Failure.** Each Deployment has 2 replicas and replaces a pod only when the new one is ready. If a new version can't start, the old pods keep serving and the job goes red. The worker has no probe, so its Deployment gets `minReadySeconds: 15`: a worker that exits at startup never counts as ready.

**Migrations.** A migration now runs without a second human step. The human review stays where it is enforced: `migration-review` fails the pull request until a human adds the label. The old pods run against the new schema during a rollout, and after a failed one, so a migration must work with the release running on the cluster. A migration that removes something merges only after the release that stopped using it has deployed, because waiting deploys are combined. `packages/db/AGENTS.md` gains that rule, and says that only the deploy job runs migrations on the cluster.

**What CI may do.** The Role names each object, so CI can't touch Postgres, Redis, their volumes, Secrets or other namespaces directly:

| Objects                                                                         | Verbs                                        |
| ------------------------------------------------------------------------------- | -------------------------------------------- |
| Deployments, Services, Ingress, PodDisruptionBudgets and NetworkPolicy, by name | get, patch, and list and watch (Deployments) |
| Job `job-alerts-migrate`                                                        | get, list, watch, patch, delete              |
| Jobs (Kubernetes can't limit `create` by name)                                  | create                                       |
| Pods                                                                            | get, list                                    |

A new kind or name in the Kustomization fails with `Forbidden`. A human applies the updated `deployer.yaml` and creates the new object once, before the merge, because CI may change named objects but not create them. `namespace.yaml` leaves the Kustomization, because CI can't manage namespaces. The runbook already applies it on its own.

The ServiceAccount's token is a `kubernetes.io/service-account-token` Secret in `deployer.yaml`, without data: Kubernetes fills it in. It doesn't expire. Deleting that Secret revokes it, and applying the file again makes a new one.

This limits accidents, not a determined attacker. Whoever can create a Job or change a Deployment can run any image and mount any Secret or volume in the namespace. A leaked `KUBECONFIG` therefore exposes the app's keys, both passwords and the whole database. The Pod Security label stops such a pod from taking over a node, and with it the rest of the cluster.

Agents may queue their own pull requests in this repository, so a merged agent change reaches the cluster without a person looking at it first (open question 1).

**Postgres and Redis.** `deploy/k8s/data/` holds its own Kustomization with the manifests from the first deploy, unchanged: names `postgres` and `redis`, labels `app: postgres` and `app: redis` (which `worker-egress` selects), the two volume claims, and passwords from Secret `data-auth`. The deploy job never applies it, so no merge can restart or change the database. The runbook gains the script that creates the passwords and settings.

## Acceptance criteria

Test file: `packages/harness/src/auto-deploy.test.ts`. Tests of `deploy.sh` run it with stand-ins for `kubectl`, `curl` and `sleep` that record each call, so no test waits in real time.

- **AC-1:** Given `images.yml`, when it is parsed, then `deploy` runs only on `push` to `main`, needs `publish`, has environment `production`, `timeout-minutes: 15` and only `contents: read`, pins the Tailscale action to a 40-character commit SHA, removes the kubeconfig in an `if: always()` step, and a push run is never cancelled. No other job references the environment or its three secrets, and no `run:` line contains `${{ secrets.`.
- **AC-2:** Given `deploy/k8s/deployer.yaml`, when it is parsed, then it has one ServiceAccount, its token Secret without data, one Role and one RoleBinding in namespace `job-alerts`, and no cluster-wide role or wildcard. Every object the Kustomization renders is covered by name with `get` and `patch`. No rule covers Secrets, volume claims or namespaces, and none names `postgres` or `redis`. `namespace.yaml` has `pod-security.kubernetes.io/enforce: baseline` and is not in the Kustomization.
- **AC-3:** Given a clean checkout of a commit, when `deploy.sh` runs and every step succeeds, then the calls are, in order: delete the migration Job with `--cascade=foreground`, create it with the worker image of that commit, wait for it, apply the Kustomization with both images at that commit, wait for both rollouts, request `/healthz`, record the commit. The script exits 0. Given uncommitted changes under `deploy/k8s`, then it exits 1 and calls nothing.
- **AC-4:** Given the migration Job reports `failed`, when `deploy.sh` runs, then at its next check, 5 seconds later at most, it prints the pod's status and the log command, but no log, and exits 1. It never applies the Kustomization. The same holds for a Job that doesn't complete within 270 seconds. Given a rollout times out or `/healthz` doesn't return 200 within 60 seconds, then it exits 1, names the step that failed and doesn't record the commit. `worker.yaml` has `minReadySeconds: 15`, and `jobs/migrate.yaml` has `activeDeadlineSeconds: 300`.
- **AC-5:** Given the human setup below is done, when a pull request that changes the API or worker merges, then the `deploy` job is green, both Deployments run images tagged with the merge commit, and `https://jobs.samuelbush.me/healthz` returns 200. Manual: the job log, and `kubectl -n job-alerts get deploy -o wide`.
- **AC-6:** Given commit A is recorded and both Deployments run it, when `deploy.sh` runs for commit B, then it changes nothing and prints `nothing to deploy` if only docs, tests, `deployer.yaml` or `deploy/k8s/data/` changed between them, and deploys if a file under a counted path changed. The `deploy` job checks out with `fetch-depth: 0`.
- **AC-7:** Given the last deploy of commit B failed after its images were applied, when `deploy.sh` runs again for B, or for a later commit C that changes only docs, then it deploys. It also deploys when no commit is recorded, when the recorded commit is unknown, or when an image tag differs from it (for example `main`, after a human applied the manifests). Given the checked-out commit is not the newest on `main`, then it changes nothing and exits 0.
- **AC-8:** Given the deployed app, when a human runs the command in the runbook that sets the worker to an image tag that doesn't exist, then `kubectl rollout status` times out, the old worker pods stay Running and `/healthz` returns 200. Running `deploy.sh` again restores the worker. Manual, with commands in `deploy/k8s/README.md`.
- **AC-9:** Given `deploy/k8s/data/`, when it is parsed, then it has one Deployment (1 replica, strategy `Recreate`), Service and volume claim each for Postgres (`postgres:18-alpine`, data at `/var/lib/postgresql`) and Redis (`redis:8-alpine`, `--maxmemory-policy noeviction`, `--appendonly yes`, a password). Passwords come only from Secret `data-auth`, the pod labels match the `worker-egress` rules, and the main Kustomization doesn't include it.
- **AC-10:** Given the cluster as it runs today, when a human runs `kubectl diff -k deploy/k8s/data`, then it prints nothing and exits 0, so saving the manifests changes nothing on the cluster. Manual.

## Human setup

Done by Sam before slice 1 merges, or the first `deploy` job fails. Exact commands come with that pull request, and each step gets a row in `docs/setup.md`.

1. Apply `deploy/k8s/namespace.yaml` and `deploy/k8s/deployer.yaml` from the control node, and build a kubeconfig from the token Secret (not from `kubectl create token`, which expires after about an hour).
2. Create a Tailscale OAuth client for `tag:ci`. The tag and its access to the API server exist already, from Portfolio.
3. Create the GitHub environment `production` in this repository, limited to `main`, with the three secrets.

## Slices

| #   | ACs                          | What ships                                                                                                           | Est. core lines |
| --- | ---------------------------- | -------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: a merge to `main` migrates, rolls out and checks the new version, with CI's own access.            | 380             |
| 2   | AC-6, AC-7, AC-8             | Merges that change nothing on the cluster are skipped, and a failed deploy is caught up. AC-8 checks a failure live. | 200             |
| 3   | AC-9, AC-10                  | The Postgres and Redis manifests in the repo, with their runbook section.                                            | 280             |

## Open questions

- [ ] 1. Should a person approve each deploy? Default: no, every merge deploys, as Sam asked. The alternative is Sam as required reviewer on the `production` environment: one click in GitHub per deploy, and nothing reaches the cluster without it. It would need its own workflow, so that a waiting deploy doesn't hold up publishing images.
- [ ] 2. Should migrations run automatically? Default: yes, because each one was already reviewed by a human before the merge. The alternative is to stop the deploy when a migration is pending, and wait for a human to run the Job.
- [ ] 3. Should CI also apply Postgres and Redis changes, as Portfolio does? Default: no. Portfolio's database is rebuilt from git at each start, but this one holds users and watches that exist nowhere else.

## Dependencies

- `kubernetes-deploy` (implemented): the manifests, images and runbook this builds on. Its "applying stays a human step" and its Out item on Postgres and Redis are replaced by this spec.
- `worker-egress` (implemented): its policy selects the Postgres and Redis labels, and is one of the objects CI may patch.
- `guardrails` (implemented): approving this spec approves the change to its AC-4 (see Scope). `migration-review` becomes the only human check on a migration.
- `watch-dashboard` (approved): slice 6 adds the web image to the deploy.
