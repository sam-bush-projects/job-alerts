---
status: approved # draft | approved | implemented | superseded
phase: MVP # Foundations | MVP | v1 | Mobile and polish | Later
packages: [harness, db]
---

# Automatic deploys

## Problem

A merge to `main` publishes new images, but Sam must run the migration Job and the rollout by hand on the cluster. The Postgres and Redis manifests exist only as a file on the control node, so the cluster can't be rebuilt from the repo. Sam asked on 2026-12-25 for deploys after each merge, like the Portfolio site, and for that setup to be saved here. Each deploy waits for one click from Sam (open question 1). This extends the plan's Hosting row (`job-notification-app-project-plan.md`), and replaces "applying stays a human step" in `kubernetes-deploy`.

## Scope

**In:**

- In `.github/workflows/images.yml`, on pushes to `main`: a `changed` job that finds out whether anything needs deploying, and a `deploy` job that waits for approval after every image is published.
- `deploy/k8s/deploy.sh`, which the job runs: migrate, apply, wait, check. A human can run the same script on the control node.
- `deploy/k8s/deployer.yaml`: a ServiceAccount for CI that can change only what a deploy needs, in namespace `job-alerts` only.
- `deploy/k8s/data/`: the Postgres and Redis manifests that run on the cluster today, applied by a human.
- `deploy/k8s/namespace.yaml` gains the Pod Security label `enforce: baseline`, `worker.yaml` gains `minReadySeconds`, and `jobs/migrate.yaml` gains `activeDeadlineSeconds`.
- Runbook changes in `deploy/k8s/README.md` and rows in `docs/setup.md`.
- A change to the `guardrails` spec, in slice 3: its AC-4 and test let workflows use only `GITHUB_TOKEN` and `CLAUDE_CODE_OAUTH_TOKEN`. They will also allow the deploy job's `KUBECONFIG`, in `images.yml` only, and its text "There is no production yet" goes.
- `guard-merge` denies approving a deployment and changing the `production` environment, and `AGENTS.md` Boundaries say that agents never do either.
- Texts this makes false, each corrected in the slice that makes it false (1 to 3): the undo commands for the NetworkPolicies in the runbook, in `network-policies` and in `worker-egress`, and the test in `network-policies.test.ts` that requires the runbook's command (see What CI may do); the runbook step in "Network policies" that runs the migration Job by hand, which could run a migration nobody approved yet; the `kubectl apply -k` in its missing-variable check, which would replace the approved images with `:main`; "applying is a human step" in `AGENTS.md`, `deploy/k8s/README.md` and `deploy/k8s/jobs/migrate.yaml`; "nothing here touches the cluster" in `images.yml`; the migration rules in `packages/db/AGENTS.md` (see Migrations); the runbook section "Roll out a new image"; the Out item and the Migrations paragraph of `kubernetes-deploy`; the `kubectl apply -k` steps for web, in the runbook's "Web" section, in `watch-dashboard` AC-23 and in its row in `docs/setup.md`; and the plan's Hosting row. Slice 5 updates the Out item "Manifests for Postgres and Redis" of `network-policies`.

**Out (and where it goes instead):**

- Database backups: a later spec. Today the data is on one node's disk, and deleting the volume claim deletes it.
- Putting `apps/web` in the cluster: `watch-dashboard` slice 6 (merged). This spec deploys its new versions: `deploy.sh` covers its image and rollout, `deployer.yaml` its objects, and `apps/web` is a counted path. AC-2, AC-3 and AC-6 fail if one is missing.
- Automatic rollback: not planned. A failed rollout leaves the old pods running (see Behaviour).
- Undoing a migration: not planned. Fix it with a new migration.
- Creating or changing the app's Secrets from CI: not planned. They stay a human step, so CI holds no Resend key or database password.
- Argo CD or Flux: not planned.

## Behaviour

**When it runs.** The `deploy` job needs `changed` and every `publish` job, runs only on `push` to `main`, and uses the GitHub environment `production`, which only `main` may use.

**Approval.** Sam is the required reviewer of `production`. GitHub holds the job and its secrets until Sam opens the run and clicks **Approve and deploy**. Sam merges most pull requests, so the environment must not prevent self-review. A deploy that isn't approved within 30 days fails and changes nothing. To make deploys fully automatic later, Sam removes the reviewer; no code changes.

**Several merges.** A waiting deploy must not hold up publishing, so the workflow no longer shares one concurrency group for all pushes to `main`. Each push gets its own group, and the jobs get fixed ones that every push shares: `publish` one per image, and `deploy` one, so two deploys never run at the same time. Neither cancels a job that is running. GitHub keeps at most one job pending per group and drops the older one, so waiting deploys may be combined into the newest. GitHub doesn't document whether a job that waits for approval holds its group. If it does, Sam approves or rejects the older deploy before the newer one asks; both orders are safe (see Never backwards).

**Reaching the cluster.** As in the Portfolio repository: the job joins the tailnet with `tailscale/github-action` as `tag:ci`, then uses a kubeconfig for `https://192.168.86.200:6443`, with `k8s.samuelbush.me` as the name the certificate must have. The runner can't look that name up: it has no public DNS record. The Tailscale login stores no secret. GitHub signs a short-lived token for the job (OIDC, `id-token: write`), and Tailscale accepts it only for the subject and branch in [Human setup](#human-setup). The client ID and audience of that login are not secrets, so they stand in the workflow. The only secret is `KUBECONFIG`, stored in the `production` environment. The Tailscale action is pinned to a full commit SHA, because it runs next to the cluster credentials. The kubeconfig file is removed at the end, also after a failure.

**Skipping.** Most merges here change only docs or tests, and must not ask for a click. The `changed` job reads the repository's deployments to `production` from the GitHub API. It prints `nothing to deploy`, and `deploy` is skipped, only if the newest deployment, by creation time, succeeded and no commit since then touched a file that reaches an image or a manifest. It looks at each commit, not at the difference between the two ends, so a change and its quick revert still count. If the newest one failed, was rejected or is still open, the next merge of any kind asks again. That includes a merge that reverts the failed change: its files equal the last success, but the cluster may already run the failed version. If there is no deployment, its commit is unknown, or the API call fails, it deploys. The paths that count are `.github/workflows/images.yml`, `Dockerfile`, `.dockerignore`, `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `tsconfig.base.json`, `patches`, `apps/api`, `apps/web`, `apps/worker`, `packages/db`, `packages/shared` and `deploy/k8s`, without `*.md`, `*.test.ts`, `*.test.tsx`, `deploy/k8s/data/` and `deployer.yaml`. The `package.json` files of `packages/harness`, `packages/retro` and `packages/test-utils` don't count, although the images copy them: they hold only dev tools, and a dependency change also changes `pnpm-lock.yaml`. The jobs check out the full history, because they compare commits.

**Never backwards.** Images are tagged with the full commit SHA, which has 64 characters here, because this repository uses SHA-256. Each run deploys its own commit, so Sam approves exactly what goes live. If a Deployment already runs an image tagged with a later commit, `deploy.sh` prints `a newer commit is already deployed`, changes nothing and exits 1, so the run doesn't count as a successful deploy. If a tag is a commit this clone doesn't know, it also exits 1 and says to run `git fetch`. A Deployment that doesn't exist yet has no tag to compare, so it doesn't stop the script: a human's run creates it. To go back, revert the change on `main` and approve that deploy. In an emergency a human runs `kubectl rollout undo`, which lasts until the next approved deploy: don't approve one before the revert has merged.

**Steps.** `deploy.sh` deploys the commit that is checked out. It refuses to run if a file under `deploy/k8s` has uncommitted changes, so manifests and images always match. It stops at the first failure:

1. If the last migration Job failed, stop and name the command that shows its log. A person reads the log and deletes the Job before the next try. (Kubernetes deletes a finished Job after a day.) Otherwise delete the old migration Job, if there is one, and wait up to 60 seconds until its pod is gone, then run it again from the worker image of this commit. With no new migration it changes nothing. It must complete within 270 seconds. The Job gets `activeDeadlineSeconds: 300`, which ends it soon after, so two migrations never run side by side. A failed Job stops the deploy at once. The script prints the pod's status and the command that shows the log, but not the log itself: this repository's Actions logs are public, and a database error can contain an email address. After a timeout Kubernetes deletes the pod and its log soon, and the message says so.
2. Apply the Kustomization with the API, web and worker images set to this commit, through a temporary overlay as in Portfolio. This needs only `kubectl`.
3. Wait for the rollouts, up to 300 seconds for all of them together.
4. Request `https://jobs.samuelbush.me/healthz` until it answers 200, for up to 60 seconds.

**Failure.** Each Deployment has 2 replicas and replaces a pod only when the new one is ready. If a new version can't start, the old pods keep serving and the job goes red. The worker has no probe, so its Deployment gets `minReadySeconds: 15`: a worker that exits at startup never counts as ready.

**Migrations.** A migration runs as part of the approved deploy, without a step of its own. The human review stays where it is enforced: `migration-review` fails the pull request until a human adds the label. The old pods run against the new schema during a rollout, and after a failed one, so a migration must work with the release running on the cluster. A migration that removes something merges only after the release that stopped using it has deployed, because one deploy can carry several merges. `packages/db/AGENTS.md` gains that rule, and says that only the deploy job runs migrations on the cluster.

**What CI may do.** The Role names each object, so CI can't touch Postgres, Redis, their volumes, Secrets or other namespaces directly:

| Objects                                                                           | Verbs                                        |
| --------------------------------------------------------------------------------- | -------------------------------------------- |
| Deployments, Services, Ingress, PodDisruptionBudgets and NetworkPolicies, by name | get, patch, and list and watch (Deployments) |
| Job `job-alerts-migrate`                                                          | get, list, watch, patch, delete              |
| Jobs (Kubernetes can't limit `create` by name)                                    | create                                       |
| Pods                                                                              | get, list                                    |

A new kind or name in the Kustomization fails with `Forbidden`. A human applies the updated `deployer.yaml` and creates the new object once, before the merge, because CI may change named objects but not create them. For the same reason, undoing a NetworkPolicy now takes two steps: delete it on the cluster, which works at once, then remove it from the Kustomization on `main` before approving another deploy. Deleting it only on the cluster makes the next deploy fail, and removing it only from `main` leaves it on the cluster, because `kubectl apply -k` deletes nothing. `namespace.yaml` leaves the Kustomization, because CI can't manage namespaces. The runbook already applies it on its own.

The ServiceAccount's token is a `kubernetes.io/service-account-token` Secret in `deployer.yaml`, without data: Kubernetes fills it in. It doesn't expire. Deleting that Secret revokes it, and applying the file again makes a new one.

This limits accidents, not a determined attacker. Whoever can create a Job or change a Deployment can run any image and mount any Secret or volume in the namespace. A leaked `KUBECONFIG` therefore exposes the app's keys, both passwords and the whole database. It also gives a way into the home network, because CI may change the NetworkPolicies that block it. The API server is reachable only through the tailnet or the home network, so the token alone isn't enough. The Pod Security label stops such a pod from taking over a node, and with it the rest of the cluster.

Agents may queue their own pull requests in this repository, so the approval is where a person looks before a change reaches the cluster. An agent that uses Sam's GitHub login could approve a deployment through the API, which is why `guard-merge` denies it. Like every hook, that prevents accidents and is not a security boundary.

**Postgres and Redis.** `deploy/k8s/data/` holds its own Kustomization with the manifests from the first deploy, unchanged: names `postgres` and `redis`, labels `app: postgres` and `app: redis` (which `worker-egress` selects), the two volume claims, and passwords from Secret `data-auth`. The deploy job never applies it, so no merge can restart or change the database. The runbook gains the script that creates the passwords and settings.

## Acceptance criteria

Test file: `packages/harness/src/auto-deploy.test.ts`. Tests of the scripts run them with stand-ins for `kubectl`, `curl`, `gh` and `sleep` that record each call, so no test waits in real time or reaches the network.

- **AC-1:** Given `images.yml`, when it is parsed, then `deploy` runs only on `push` to `main`, needs `publish`, has environment `production`, `timeout-minutes: 15` and only `contents: read` and `id-token: write`, pins the Tailscale action to a 40-character commit SHA, gives it a literal client ID, the audience `api.tailscale.com/<client ID>`, the tag `tag:ci` and no other input, removes the kubeconfig in an `if: always()` step, and checks out with `fetch-depth: 0`. The concurrency group of a push run is unique to its commit, `publish` has one group per image and `deploy` one group, both the same for every push, and none of these cancels a running job. No other job references the environment or its secret `KUBECONFIG`, or may ask for a signed token, and no `run:` line contains `${{ secrets.`. The runbook's "CI access" names the exact subject and `ref` claim from Human setup, and no `TS_OAUTH_` secret.
- **AC-2:** Given `deploy/k8s/deployer.yaml`, when it is parsed, then it has one ServiceAccount, its token Secret without data, one Role and one RoleBinding in namespace `job-alerts`, and no cluster-wide role or wildcard. Every object the Kustomization renders is covered by name with `get` and `patch`. The Role's rules equal the table in What CI may do exactly, so an extra resource such as `pods/exec`, or a missing verb, fails the test. None names the `postgres` or `redis` Deployments or Services. `namespace.yaml` has `pod-security.kubernetes.io/enforce: baseline` and is not in the Kustomization. `worker.yaml` has `minReadySeconds: 15`.
- **AC-3:** Given a clean checkout of a commit, when `deploy.sh` runs and every step succeeds, then the calls that change the cluster, with the waits and the final check, are in this order: delete the migration Job with `--cascade=foreground`, create it with the worker image of that commit, wait for it, apply the Kustomization with every app image at that commit, wait for the rollout of every Deployment the Kustomization renders, request `/healthz`. The script exits 0. The calls that only read, such as the image tags, come before them. A migration Job that doesn't exist counts as deleted. Given any of these calls fails (`/healthz` only after its 60 seconds of retries), then it exits 1, makes none of the later calls and never prints the migration log. Given uncommitted changes under `deploy/k8s`, then it exits 1 and calls nothing. Given the last migration Job failed before the run, then it exits 1 with the command that shows its log and changes nothing. Given an image tag on any Deployment is a later commit than the checked-out one, then it exits 1, prints `a newer commit is already deployed` and changes nothing. Given a tag that is a commit unknown to the clone, then it exits 1 and names `git fetch`. Given a tag that isn't a 64-character SHA, such as `main`, or a Deployment that doesn't exist yet, then it deploys. The test uses a temporary repository made with `git init --object-format=sha256`.
- **AC-4:** Given the migration Job reports `failed`, when `deploy.sh` runs, then at its next check, 5 seconds later at most, it prints the pod's status and the log command, but no log, and exits 1. It never applies the Kustomization. The same holds for a Job that doesn't complete within 270 seconds, and for an old Job that isn't gone after 60 seconds. Given the rollouts take longer than 300 seconds together or `/healthz` doesn't return 200 within 60 seconds, then it exits 1 and names the step that failed. `jobs/migrate.yaml` has `activeDeadlineSeconds: 300`.
- **AC-5:** Given the human setup below is done, when a pull request that changes the API, web or worker merges, then the `deploy` job waits and nothing on the cluster changes. After Sam approves it, the job is green, every Deployment runs an image tagged with the merge commit, and `https://jobs.samuelbush.me/healthz` returns 200. Manual: the job log, and `kubectl -n job-alerts get deploy -o wide`.
- **AC-6:** Given the newest `production` deployment is commit A and succeeded, when the `changed` job runs for commit B, then it prints `nothing to deploy` and `deploy` is skipped if only docs, tests, `deployer.yaml` or `deploy/k8s/data/` changed between them, and `deploy` runs if a file under a counted path changed. Every app with a Deployment in the Kustomization has its `apps/` folder among the counted paths. `deploy` needs `changed`, which has only `contents: read` and `deployments: read`.
- **AC-7:** Given commit A deployed and the newer deployment of commit B failed, was rejected or is still open, when `changed` runs for commit C, then `deploy` runs, both when C changes only docs and when C reverts B. Given B never got a deployment, then `deploy` runs if any commit after A touched a counted path, also when C reverts B. `deploy` also runs when there is no deployment, when its commit is unknown, or when the API call fails.
- **AC-8:** Given the deployed app, when a human runs the command in the runbook that sets the worker to an image tag that doesn't exist, then `kubectl rollout status` times out, the old worker pods stay Running and `/healthz` returns 200. `kubectl rollout undo` restores the worker. Manual, with commands in `deploy/k8s/README.md`.
- **AC-9:** Given `deploy/k8s/data/`, when it is parsed, then it has one Deployment (1 replica, strategy `Recreate`), Service and volume claim each for Postgres (`postgres:18-alpine`, data at `/var/lib/postgresql`) and Redis (`redis:8-alpine`, `--maxmemory-policy noeviction`, `--appendonly yes`, a password). Passwords come only from Secret `data-auth`, the pod labels match the `worker-egress` rules, and the main Kustomization doesn't include it.
- **AC-10:** Given the cluster as it runs today, when a human runs `kubectl diff -k deploy/k8s/data`, then it prints nothing and exits 0, so saving the manifests changes nothing on the cluster. Manual.

- **AC-11:** Given a Bash payload, when `guard-merge` runs, then it denies a `gh api` call that posts to `…/actions/runs/<id>/pending_deployments`, one that writes to `…/environments/production` or below it, `gh secret` and `gh variable` `set` and `delete` with `--env production` or `-e production`, and a GraphQL call with `approveDeployments`, `updateEnvironment` or `deleteEnvironment`. It allows reading both. `AGENTS.md` Boundaries say that agents never approve a deployment or change that environment. Test file: `packages/harness/src/hooks.test.ts`.

## Human setup

Done by Sam after slice 2 merges and before the login with OIDC does. Slice 3 merged before it was done, so its first `deploy` job failed and GitHub created `production` without a reviewer. Exact commands come with slice 2, and each step gets a row in `docs/setup.md`.

1. The runbook's "Network policies" section is done (2026-12-25). It came first, because CI may change the policies but not create them. For the same reason, make the `job-alerts-web` image package public and put web on the cluster (the runbook's "Web" section). Then check that the running pods meet the new Pod Security label (`kubectl label --dry-run=server` prints a warning for each that doesn't). Apply `deploy/k8s/namespace.yaml` and `deploy/k8s/deployer.yaml` from the control node, and build a kubeconfig from the token Secret (not from `kubectl create token`, which expires after about an hour).
2. Create a Tailscale federated identity: issuer GitHub Actions, subject `repo:sam-bush-projects@368335401/job-alerts@1483018989:environment:production`, custom claim `ref` = `refs/heads/main`, scope Auth Keys: Write only, tag `tag:ci`. Its client ID goes into `images.yml`. The subject is GitHub's format with the owner and repository IDs, which repositories created after 2026-07-15 use. Without a `*`, no other repository, environment or branch matches. The tag and its access to the API server exist already, from Portfolio.
3. Create the GitHub environment `production` in this repository: first limit it to `main` and add Sam as required reviewer, with self-review allowed, and only then add the secret `KUBECONFIG`.

## Slices

| #   | ACs         | What ships                                                                                                                                    | Est. core lines |
| --- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-3        | Walking skeleton: a human deploys the checked-out commit with one command, `deploy.sh`, which migrates, rolls out and checks the new version. | 400             |
| 2   | AC-2, AC-11 | The limited cluster access for CI, which nothing uses yet, and the guard that stops agents from approving a deploy.                           | 340             |
| 3   | AC-1, AC-5  | After a merge to `main` and Sam's click, CI runs `deploy.sh`.                                                                                 | 300             |
| 4   | AC-6, AC-7  | Merges that change nothing on the cluster don't ask for a click.                                                                              | 370             |
| 5   | AC-9, AC-10 | The Postgres and Redis manifests in the repo, with their runbook section.                                                                     | 280             |
| 6   | AC-4, AC-8  | Each failure of a deploy has a time limit and a clear message.                                                                                | 250             |

Size signs: slice 2 joins two things and changes files in two areas, because the guard must exist before the approval does. Slice 6 split off from slice 4, which first joined skipping and time limits: together they came out at 579 lines, over the 400 at which this spec splits them. It doesn't need slice 5. Slices 1 and 3 correct the specs named in Scope, so `pnpm slice:size` exits 1. Sam approved that on 2026-12-25 with the plan, but not going over the 600-line cap. Slice 5 corrects one line of `network-policies`, so it needs the same approval. Until slice 4 merges, every merge asks for a click.

## Open questions

- [x] 1. Should a person approve each deploy? **Yes, one click from Sam in GitHub per deploy** (Sam, 2026-12-25, with the build plan). The reason is that agents can queue their own pull requests and the database has no backups yet. The alternative is that every merge deploys by itself: Sam leaves out the required reviewer, and nothing else changes.
- [x] 2. Should migrations run automatically? **Yes** (Sam, 2026-12-25), because each one was already reviewed by a human before the merge. The alternative is to stop the deploy when a migration is pending, and wait for a human to run the Job.
- [x] 3. Should CI also apply Postgres and Redis changes, as Portfolio does? **No** (Sam, 2026-12-25). Portfolio's database is rebuilt from git at each start, but this one holds users and watches that exist nowhere else.

Changes after Sam's approval: one click instead of automatic deploys, the `changed` job that asks GitHub instead of the cluster, the guard on approvals (AC-11), and tighter wording in AC-1 to AC-7. PR 139 added the fixed `deploy` concurrency group, moved the check for a failed migration Job into the first slice, and added the first setup step (the "Network policies" section). With the plan Sam approved on 2026-12-25: the first slice became three, web is covered, and undoing a NetworkPolicy takes two steps. `patches` and `tsconfig.base.json` became counted paths, because the images copy them. Sam asked on 2026-12-26 for a login to Tailscale with OIDC, as Portfolio now has, instead of an OAuth client secret: it changed AC-1, AC-4 of `guardrails`, Reaching the cluster and Human setup. The first deploy that got past the Tailscale login, on 2026-12-26, showed that CI can't look up `k8s.samuelbush.me`, so the CI kubeconfig now holds the node's address (Reaching the cluster). Slice 1's pull request, for Sam to confirm by merging it: a Deployment that doesn't exist yet doesn't stop the script (AC-3), and `*.test.tsx` files and three dev-only `package.json` files don't count (Skipping).

## Results

2026-12-26 UTC, from the logs of the `images` runs on GitHub, Cloudflare's security events for the health check, and Sam's terminal on the control node. Both deploys waited until Sam approved them.

- **AC-5:** partly seen, in two deploys. The image tags are confirmed.
  - Run 51998765290 (`dc91b0b`) carried merges that change the API, web and the worker. The migration and all three rollouts succeeded, but the job was red: `/healthz` did not answer 200. Cloudflare's security events show that Bot Fight Mode challenged the runner's requests, and Sam then turned it off.
  - Run 51999266260 (`b8a4c15`, a merge that changes only docs) was green in 1 minute 40 seconds. `deploy.sh` rolled out all three Deployments and ended with `deploy: b8a4c15… is live`, and `https://jobs.samuelbush.me/healthz` returned 200, also from outside GitHub.
  - Sam ran `kubectl -n job-alerts get deploy -o wide` on the control node after it, at about 20:20 UTC. The API, web and worker each showed 2/2 ready, with the image tag `b8a4c1531c2e23ae4b9fa5790de86045634a54c2b87d76276abaa30305d1a792`.
  - Left: a green job for a merge that itself changes the API, web or worker, and the output of `kubectl -n job-alerts get deploy -o wide` after it.

2026-12-29 UTC, from the log of the `images` run on GitHub and Sam's terminal on the control node.

- **AC-4:** the first deploy with the time limits, run 52245171584 (`003f468`), was green in 1 minute 2 seconds. No limit was reached, so the limits themselves are proven only by the tests.
- **AC-8:** passed. Sam ran the runbook's "Check: a broken worker keeps the old one running" at about 04:35 UTC, with no deploy running or waiting.
  - `kubectl set image` to the tag `no-such-tag`, then `kubectl rollout status --timeout=60s`: `error: timed out waiting for the condition`.
  - The new pod showed `ImagePullBackOff`. The two old pods stayed `1/1 Running` with 0 restarts, and `/healthz` returned 200.
  - `kubectl rollout undo`: `rolled back`, then `successfully rolled out`. kubectl also warned that the undo doesn't update its `last-applied-configuration` annotation. The next deploy sets every image again.

## Dependencies

- `kubernetes-deploy` (implemented): the manifests, images and runbook this builds on. Its "applying stays a human step" and its Out item on Postgres and Redis are replaced by this spec.
- `worker-egress` (implemented): its policy selects the Postgres and Redis labels, and is one of the objects CI may patch.
- `network-policies` (implemented): its five policies are in the Kustomization, so CI may patch them.
- `guardrails` (implemented): approving this spec approves the change to its AC-4 (see Scope). `migration-review` is the human check of a migration's SQL.
- `hooks` (implemented): `guard-merge` gains the denials in AC-11.
- `watch-dashboard` (approved): its slice 6 (merged) added the web image and manifests that this spec deploys.
