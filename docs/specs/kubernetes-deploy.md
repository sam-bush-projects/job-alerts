---
status: implemented
phase: MVP
packages: [api, worker, db, harness]
---

# Kubernetes deployment

## Problem

The worker and API only run on a developer's laptop (`pnpm dev`), so alerts stop when the laptop is off. Sam runs a highly available Kubernetes cluster and wants the API and worker deployed there, with the Resend key and other settings in a Kubernetes Secret instead of a `.env` file.

The plan's Hosting row (`job-notification-app-project-plan.md`, Technical choices) names Railway or Fly.io for the API, worker, Postgres and Redis. This spec replaces that row's API and worker hosting with Sam's cluster. The plan row is updated in the same PR. Web runs in the same cluster since `watch-dashboard` slice 6.

## Scope

**In:**

- One root `Dockerfile` with an `api` target and a `worker` target, running the TypeScript sources with Node 26 as a non-root user.
- A GitHub Actions workflow that builds both images on every pull request and pushes them to GHCR on every push to `main`.
- Kustomize manifests in `deploy/k8s/`: namespace, worker Deployment, API Deployment, Service and Ingress, a PodDisruptionBudget per Deployment, and a migration Job.
- `deploy/k8s/secret.example.env`, listing every variable the two apps read, with placeholder values only.
- `GET /healthz` on the API, for the probes.
- A runbook section in `deploy/k8s/README.md`: create the Secret, run the migration Job, apply, check.

**Out (and where it goes instead):**

- Running Postgres and Redis in the cluster. The apps take `DATABASE_URL` and `REDIS_URL` from the Secret, and where those point is Sam's choice (open question 2). A later spec can add them if wanted.
- Deploying `apps/web`. It didn't exist yet. The `watch-dashboard` spec deploys it, to the same cluster.
- Automatic rollout to the cluster. The `auto-deploy` spec adds it: a job in `images.yml` deploys each merge after a human approves it. Argo CD and Flux are not planned.
- Secret management tooling (Sealed Secrets, External Secrets, SOPS). Not planned. The Secret is created by hand with `kubectl create secret`.
- Sentry and metrics. These go with the plan's Observability row.

## Behaviour

**Images.** `docker build --target api .` and `docker build --target worker .` build from the repo root. Each image installs production dependencies only (`pnpm install --frozen-lockfile --prod --ignore-scripts --filter @job-alerts/<app>...`) and keeps the pnpm workspace layout under `/app`, with the app's directory as the working directory. It doesn't use `pnpm deploy`, which would put the TypeScript sources of `@job-alerts/db` and `@job-alerts/shared` under `node_modules`, where Node refuses to strip types. Each image runs as a non-root user (uid 10001), and starts with `node src/main.ts`. Neither image contains a `.env` file. The apps already read `process.env`, and `--env-file-if-exists` is a no-op when the file is missing.

**Publishing.** `.github/workflows/images.yml` builds both targets on `pull_request` and `merge_group` without pushing. On `push` to `main`, it pushes `ghcr.io/sam-bush-projects/job-alerts-api` and `ghcr.io/sam-bush-projects/job-alerts-worker`, tagged with the full commit SHA and `main`. The workflow uses `actions/checkout` v7 or later, because this repository uses SHA-256 object IDs.

**Secret.** One Secret, `job-alerts`, in namespace `job-alerts`, created by a human. Both Deployments load it with `envFrom.secretRef`. Its keys are the union of the variables in the worker and API env schemas. `secret.example.env` lists them, and a human runs `kubectl create secret generic job-alerts -n job-alerts --from-env-file=<their filled-in copy>`. No manifest in the repo contains a Secret with data.

**Worker.** A Deployment with 2 replicas. Pods are spread across nodes with a preferred `podAntiAffinity` on `kubernetes.io/hostname`, and a PodDisruptionBudget keeps `minAvailable: 1`. Running 2 replicas is safe: `schedule-checks` uses `upsertJobScheduler` with a fixed id, so both replicas share one schedule, and the store skips duplicate postings and alerts. The worker has no HTTP server, so it has no probes. A crash restarts the container.

**API.** A Deployment with 2 replicas, the same anti-affinity, and a PodDisruptionBudget with `minAvailable: 1`. `HOST=0.0.0.0` and `PORT=3001` are set in the manifest, not the Secret. Readiness and liveness probes call `GET /healthz` on port 3001. A Service maps port 80 to 3001. An Ingress routes a placeholder host to the Service. The worker's `APP_URL` must be the public URL that Ingress serves, because unsubscribe links point at the API. The API reads the visitor's IP from `X-Forwarded-For` only when the request comes from a proxy listed in `TRUST_PROXY` (set in the manifest to the private ranges `10.0.0.0/8,172.16.0.0/12,192.168.0.0/16`), so the per-IP sign-in limit from `auth-magic-link` counts each visitor, not the Ingress controller. With `TRUST_PROXY` unset, the API uses the socket address, as it does today.

**Health.** `GET /healthz` returns 200 with `{"status":"ok"}` and touches neither the database nor Redis, so a database outage doesn't restart every API pod. Requests to it aren't logged at `info`.

**Migrations.** `deploy/k8s/jobs/migrate.yaml` is a Job that runs `node packages/db/src/bin/migrate.ts` from the worker image with the same Secret. It is left out of the Kustomization on purpose: `deploy/k8s/deploy.sh` runs it before it rolls out a new image (`auto-deploy`). The human review of a migration happens on its pull request.

## Acceptance criteria

Test file: `packages/harness/src/deploy.test.ts` (override per criterion if needed)

- **AC-1:** Given the API is running, when a client sends `GET /healthz` with no cookie or token, then the response is 200 with body `{"status":"ok"}`, and the handler doesn't call the database. Test file: `apps/api/src/health.test.ts`.
- **AC-2:** Given the root `Dockerfile`, when it is parsed, then it has stages named `api` and `worker`, each final stage sets `USER` to a non-root uid, neither copies a file matching `.env` or `.env.*` other than `.env.example`, and each `CMD` runs `node src/main.ts`. CI also runs `docker build --target api .` and `docker build --target worker .`, and both exit 0 (`images.yml`, pull_request job).
- **AC-3:** Given `deploy/k8s/worker.yaml`, when it is parsed, then it is a Deployment in namespace `job-alerts` with `replicas: 2`, a preferred `podAntiAffinity` on `kubernetes.io/hostname`, `envFrom` with `secretRef.name: job-alerts`, CPU and memory requests and limits, and an image from `ghcr.io/sam-bush-projects/job-alerts-worker`.
- **AC-4:** Given `deploy/k8s/api.yaml`, when it is parsed, then it holds a Deployment with `replicas: 2`, the same anti-affinity and `envFrom`, env `HOST=0.0.0.0` and `PORT=3001`, and readiness and liveness probes on `GET /healthz` port 3001, plus a Service mapping port 80 to 3001 and an Ingress that routes `/healthz` to that Service (`watch-dashboard` AC-22 lists the Ingress paths; `/` goes to web).
- **AC-5:** Given the manifests in `deploy/k8s/`, when they are parsed, then there is exactly one PodDisruptionBudget for each of the worker and API, each with `minAvailable: 1` and a selector that matches its Deployment's pod labels. Web has its own (`watch-dashboard` AC-21).
- **AC-6:** Given `deploy/k8s/secret.example.env` and the worker and API env schemas, when they are compared, then the example's keys equal the union of both schemas' keys except `HOST`, `PORT` and `TRUST_PROXY` (set in the API manifest), every value is a placeholder (`RESEND_API_KEY` starts `re_placeholder`), and no file under `deploy/` holds a `kind: Secret` with `data` or `stringData`.
- **AC-7:** Given `deploy/k8s/jobs/migrate.yaml`, when it is parsed, then it is a Job that runs `node packages/db/src/bin/migrate.ts` from the worker image with `envFrom` on Secret `job-alerts` and `restartPolicy: Never`, and `deploy/k8s/kustomization.yaml` does not list it.
- **AC-8:** Given `.github/workflows/images.yml`, when it is parsed, then it triggers on `pull_request`, `merge_group` and `push` to `main`, uses `actions/checkout` v7 or later, has `packages: write` only on the push job, and pushes the `api` and `worker` images tagged with `${{ github.sha }}` only on `push` to `main` (`watch-dashboard` AC-20 adds `web`).
- **AC-9:** Given a cluster with the Secret created and the migration Job finished, when a human runs `kubectl apply -k deploy/k8s`, then both worker pods log `worker ready`, both API pods become Ready, `curl https://<ingress host>/healthz` returns 200, and a watch added with `pnpm watch:add` against the cluster's database leads to an alert email from `jobs@alerts.samuelbush.me` within 5 minutes of the first check that finds a new matching posting (watches are checked every 30 minutes; the runbook shows how to make a test watch due now). Manual: the procedure and exact commands are in `deploy/k8s/README.md`.
- **AC-10:** Given the Secret is missing `RESEND_API_KEY`, when the worker pod starts, then the container exits with code 1, its log names `RESEND_API_KEY` and contains no other variable's value, and the API pods are unaffected and stay Ready. Manual: `kubectl -n job-alerts logs deploy/job-alerts-worker` after removing the key from a test Secret, with commands in `deploy/k8s/README.md`.
- **AC-11:** Given `TRUST_PROXY=10.0.0.0/8`, when a request arrives from `10.1.2.3` with `X-Forwarded-For: 203.0.113.7`, then `request.ip` is `203.0.113.7`; given `TRUST_PROXY` unset, the same request's `request.ip` is `10.1.2.3`; and `deploy/k8s/api.yaml` sets `TRUST_PROXY` on the API container. Test files: `apps/api/src/trust-proxy.test.ts` and `packages/harness/src/deploy.test.ts`.

## Slices

| #   | ACs                     | What ships                                                                                                           | Est. core lines |
| --- | ----------------------- | -------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-2, AC-3, AC-6, AC-8  | Walking skeleton: Dockerfile, image workflow, worker Deployment wired to the Secret, secret example, harness checks. | 350             |
| 2   | AC-1, AC-4, AC-5, AC-11 | API `/healthz`, API Deployment, Service, Ingress and both PodDisruptionBudgets.                                      | 250             |
| 3   | AC-7, AC-9, AC-10       | Migration Job, `deploy/k8s/README.md` runbook, first real deploy and alert.                                          | 150             |

## Open questions

All six defaults were accepted when Sam approved the spec on 2026-12-21.

Changes after approval, accepted by Sam with the build plan on 2026-12-22 (`/mnt/project-files/kubernetes-deploy/plan.md`, questions 1, 2 and 4): the Images paragraph uses the workspace layout instead of `pnpm deploy`; AC-6 leaves out `HOST` and `PORT`; AC-10 moves to slice 3, because its API half needs the API deployed.

- [x] 1. How do you deploy to the cluster: plain `kubectl apply -k`, Helm, or GitOps (Argo CD or Flux)? Default: a plain Kustomize base in `deploy/k8s/`, which Argo CD and Flux can both point at unchanged.
- [x] 2. Where do Postgres and Redis run? Default: you provide them (in-cluster operators like CloudNativePG, or managed services), and the apps only get `DATABASE_URL` and `REDIS_URL` from the Secret.
- [x] 3. Which Ingress controller and public host? Default: no `ingressClassName` in the base, so the cluster default applies, and host `jobs.samuelbush.me`, with TLS left to your cert-manager setup through an annotation you add (the TLS part is replaced by question 9).
- [x] 4. Can the cluster pull from GHCR? Default: images are public, since the repo has no secrets in it. If the repo stays private, you add an `imagePullSecret` named `ghcr` in the namespace and the Deployments reference it.
- [x] 5. CPU architecture? Default: `linux/amd64` and `linux/arm64` both built, in case the cluster has ARM nodes.
- [x] 6. Testing manifests needs a YAML parser. Default: add `yaml` as a dev dependency of `packages/harness` only.
- [x] 7. Added 2026-12-23 for the sign-in rate limit (`auth-magic-link`); approved by Sam merging the slice 2 PR (#68): AC-11, `TRUST_PROXY`, and AC-6 leaving `TRUST_PROXY` out of the example like `HOST` and `PORT`. Default: trust the three private IPv4 ranges, which covers an Ingress controller inside a home or self-hosted cluster. If a cloud load balancer sits in front with a public IP, its range must be added too.
- [x] 8. Added 2026-12-23 with slice 3; approved by Sam merging the slice 3 PR (#72): AC-9's 5 minutes count from the check that finds the posting, not from when the posting appears, because each watch is checked every 30 minutes (`CHECK_INTERVAL_MS`). Default: this wording.
- [x] 9. Added 2026-12-25; decided by Sam: public traffic reaches the Ingress through the Cloudflare Tunnel, not DNS pointed at the cluster, so no router port is open and the home IP address stays private. This replaces the TLS part of question 3: Cloudflare terminates HTTPS and cert-manager isn't used. Traefik must trust `X-Forwarded-For` from the pod network, or `TRUST_PROXY` (AC-11) sees every visitor as a `cloudflared` pod. The steps are in `deploy/k8s/README.md`, Public access.

## Live procedure results

Run by Sam on 2026-12-25 UTC on the cluster, from the control node, with the `:main` images pulled at the rollout of about 05:56 UTC (`main` at `cdcaab8` or `cd3b9ef`; both are after #72 and change no app code or migration). Postgres and Redis run in the `job-alerts` namespace (`deploy/postgres`, `deploy/redis`).

- **AC-9:** passed. The migration Job (`kubectl apply -f deploy/k8s/jobs/migrate.yaml`) logged `Migrations applied.`, both rollouts finished, both worker pods logged `worker ready`, both API pods were Ready and `https://jobs.samuelbush.me/healthz` returned 200 from outside the cluster. Two differences from the runbook steps 4 to 6:
  - The watch was created through the API, not `pnpm watch:add` over a port-forward, because the control node has no workspace install and the API's watch routes now exist: `POST /auth/sign-in`, `curl -c cookies -X POST <link>` (303), then `curl -b cookies -d '{"url":"https://jobs.samuelbush.me/job-alerts-test/","include":["engineer"],"exclude":[]}' https://jobs.samuelbush.me/watches`. The runbook's `watch:add` path is still unrun.
  - The page was a throwaway nginx Deployment, Service and Ingress in the namespace, serving one schema.org JobPosting from a ConfigMap at `/job-alerts-test/`. A first try on a BambooHR careers page failed with `no schema.org JobPosting and no CSS rule`. The first check baselined the test page (`last_posting_count` 1, no error). A second posting ("Test Platform Engineer") was published by replacing the ConfigMap, and at 06:20:09 UTC the watch was made due with `update watch set last_checked_at = null where id = '<id>'` (no `delete from posting`). The alert email from `jobs@alerts.samuelbush.me` arrived at 06:20 UTC, with the posting link, the matched keyword and an unsubscribe link. The watch and the page were then deleted.
- **AC-10:** passed. The key was removed with `kubectl -n job-alerts patch secret job-alerts --type=json -p '[{"op":"remove","path":"/data/RESEND_API_KEY"}]'` (saved first to a mode-600 patch file, not the runbook's test env file) and the worker scaled 0 then 2. Both worker pods exited with code 1 (`lastState.terminated.exitCode`), both API pods stayed `1/1` and `/healthz` returned 200. The key was restored with `kubectl patch --type=merge --patch-file` and both workers logged `worker ready`. `kubectl logs --previous` could no longer retrieve the crashed containers' logs, so the log line was checked with a one-off pod that has the real Secret and an empty key (`env.ts` rejects an empty value the same way as a missing one): `kubectl -n job-alerts run ac10-check --rm -i --restart=Never --image=ghcr.io/sam-bush-projects/job-alerts-worker:main --overrides='{"spec":{"containers":[{"name":"ac10-check","image":"ghcr.io/sam-bush-projects/job-alerts-worker:main","envFrom":[{"secretRef":{"name":"job-alerts"}}],"env":[{"name":"RESEND_API_KEY","value":""}]}]}}'`. It printed only `Invalid or missing environment variables: RESEND_API_KEY` and exited 1.

## Dependencies

- `alert-email` (worker env: `RESEND_API_KEY`, `ALERT_FROM_EMAIL`, `APP_URL`, `UNSUBSCRIBE_SECRET`).
- `watch-management` (unsubscribe links point at the API, so `APP_URL` must reach them; in the cluster, web and API share one host: `watch-dashboard`).
- `watch-check` (the `schedule-checks` scheduler that makes 2 worker replicas safe).
- `guardrails` (no production credentials in the repo; migrations reviewed by a human before the Job runs).
- `pr-loop` (`images.yml` triggers on `merge_group` so it can be made a required check).
