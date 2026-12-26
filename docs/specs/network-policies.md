---
status: implemented
phase: MVP
packages: [harness]
---

# Network policies

## Problem

`jobs.samuelbush.me` is public, and the `job-alerts` namespace has no limits on who may connect to its API, Postgres and Redis. Any pod in the cluster can try the database or add queue jobs, and can call the API directly with a made-up `X-Forwarded-For`, which `TRUST_PROXY` believes. A pod in the namespace that is broken into can also connect to the rest of the cluster and the home network. `worker-egress` closes this for the worker's outgoing connections only. This spec covers the rest. It hardens the deployment in the plan's Hosting row (`job-notification-app-project-plan.md`).

## Scope

**In:**

- A default-deny NetworkPolicy, in both directions, for every pod in `job-alerts`.
- Allow rules for the API, Postgres, Redis and the migration Job.
- A runbook section in `deploy/k8s/README.md`: check labels, probe, apply, verify, undo.

**Out (and where it goes instead):**

- The worker's outgoing connections: `worker-egress` (PR 134). Its policy is not changed.
- The `portfolio` namespace, including `cloudflared`: the portfolio repository.
- Limiting who may connect to Traefik: a policy in the `traefik` namespace, which neither repository manages. Not planned here.
- Manifests for Postgres and Redis: not planned (`kubernetes-deploy`, Out). Only their labels are used.
- Passwords and TLS on Postgres and Redis: not planned here.

This replaces the `worker-egress` Out item that says policies for the API, Postgres, Redis and the migration Job are not planned. The slice updates that line to point here.

## Behaviour

`deploy/k8s/network-policies.yaml` holds five NetworkPolicies and is in the Kustomization. `default-deny` selects every pod and allows nothing. The other four, together with the worker's policy, add back only these connections:

| Pod           | From                                 | To                                                            |
| ------------- | ------------------------------------ | ------------------------------------------------------------- |
| API           | Traefik, TCP 3001                    | Postgres TCP 5432, Redis TCP 6379, cluster DNS UDP and TCP 53 |
| Postgres      | API, worker, migration Job, TCP 5432 | nothing                                                       |
| Redis         | API, worker, TCP 6379                | nothing                                                       |
| Migration Job | nobody                               | Postgres TCP 5432, cluster DNS UDP and TCP 53                 |
| Worker        | nobody                               | unchanged: `worker-egress`                                    |

Web (`watch-dashboard` slice 6) came later. Its policy is in `web.yaml`: from Traefik on TCP 3000, to nothing.

- **Selectors.** Traefik is `app.kubernetes.io/name: traefik` in namespace `traefik`. Cluster DNS is `k8s-app: kube-dns` in `kube-system`. Postgres is `app: postgres` and Redis is `app: redis`, both in this namespace. The API, worker and Job use their `app.kubernetes.io/name` and `app.kubernetes.io/component` labels.
- **The API makes no other connection.** It queues sign-in emails in Redis, and the worker sends them through Resend, so blocking the API from the internet stops no email.
- **Port 3001, not 80.** A policy applies to the pod's port, after the Service has translated it.
- **Health probes keep working.** Cilium, the cluster's network plugin, always allows a node to reach its own pods by default. For the same reason, anything running directly on a node can still reach the pods on that node.
- **Other pods in the namespace lose the network,** for example a throwaway test pod or a future backup job, until they get a rule of their own.
- **`default-deny` comes last in the file,** so `kubectl apply -f`, which the runbook uses, creates the allow rules first. `kubectl apply -k` sorts by name, so a first apply that way can block traffic for a moment.

## Acceptance criteria

Test file: `packages/harness/src/network-policies.test.ts`

- **AC-1:** Given `deploy/k8s/network-policies.yaml`, when it is parsed, then it holds exactly five NetworkPolicies in namespace `job-alerts`, the last one has an empty `podSelector`, `policyTypes: [Ingress, Egress]` and no rules, and `kustomization.yaml` lists the file.
- **AC-2:** Given the four allow policies, when they are parsed, then their rules equal the table above, every rule names both its peers and its ports, and none has an `ipBlock`.
- **AC-3:** Given the API, worker and migration Job manifests, when their pod labels are compared with the policies' selectors, then the API and Job policies each select only their own pods, the Postgres rule admits all three, and the Redis rule admits the API and worker but not the Job.
- **AC-4:** Given the policies are not yet applied, when the probe below runs from namespace `default`, then `api`, `postgres` and `redis` print `open`; given they are applied, then all three print `blocked`. Manual, by a human on the control node.
- **AC-5:** Given the policies are applied and the API and worker restarted, when a human requests a sign-in link and runs the migration Job again, then both Deployments finish their rollout, `https://jobs.samuelbush.me/healthz` returns 200, the sign-in email arrives within 5 minutes, and the Job logs `Migrations applied.` Manual, by a human on the control node.

The probe for AC-4 changes nothing, and its pod is deleted when it ends:

```bash
kubectl -n default run netpol-probe --rm -i --restart=Never --image=busybox:1.37 -- sh -c '
for target in api:job-alerts-api:80 postgres:postgres:5432 redis:redis:6379; do
  IFS=: read -r name service port <<END
$target
END
  if nc -z -w 5 "$service.job-alerts" "$port"; then echo "$name: open"; else echo "$name: blocked"; fi
done'
```

The commands for AC-5:

```bash
kubectl -n job-alerts rollout restart deploy/job-alerts-api deploy/job-alerts-worker
kubectl -n job-alerts rollout status deploy/job-alerts-api
kubectl -n job-alerts rollout status deploy/job-alerts-worker
curl -sS -o /dev/null -w '%{http_code}\n' https://jobs.samuelbush.me/healthz
curl -sS -X POST https://jobs.samuelbush.me/auth/sign-in \
  -H 'content-type: application/json' -d '{"email":"you@example.com"}'
image=$(kubectl -n job-alerts get deploy job-alerts-worker -o jsonpath='{.spec.template.spec.containers[0].image}')
kubectl -n job-alerts delete job job-alerts-migrate --ignore-not-found
sed "s|image: .*job-alerts-worker:main$|image: ${image:?}|" deploy/k8s/jobs/migrate.yaml | kubectl apply -f -
kubectl -n job-alerts wait --for=condition=complete job/job-alerts-migrate --timeout=5m
kubectl -n job-alerts logs job/job-alerts-migrate
```

To undo, leaving the worker's policy in place: `kubectl delete -f deploy/k8s/network-policies.yaml`. Then remove `network-policies.yaml` from `kustomization.yaml` on `main` before anyone approves another deploy: the deploy job can't create a deleted policy, so until then its deploys fail.

## Slices

| #   | ACs                          | What ships                                                                                                | Est. core lines |
| --- | ---------------------------- | --------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4, AC-5 | Walking skeleton: the five policies in the Kustomization, their checks and the runbook, then a live check | 380             |

One slice, because default deny without the allow rules takes the site down. It builds on PR 134, because default deny without the worker's policy would cut the worker off.

## Open questions

Sam approved the spec on 2026-12-25 with the defaults.

- [x] 1. Does anything else connect to this Postgres or Redis, such as a backup job or an admin tool in another namespace? Default: no. `kubectl port-forward` should keep working, because its traffic comes from the pod's own node.
- [x] 2. Is Traefik on the pod network, not the host's? The policy can't match it by label on the host network. Default: yes. The runbook checks that `kubectl -n traefik get pods -o wide` shows `10.244.x.x` addresses before anything is applied.
- [x] 3. Do the live Postgres and Redis pods carry `app: postgres` and `app: redis`? Default: yes, as `worker-egress` records. The runbook checks it before anything is applied.

## Live procedure results

Run by Sam on 2026-12-25 UTC (about 21:48) on the control node, with the policies as merged in #135 (`53d8187`), applied with `kubectl apply -f` on the file's raw GitHub URL. The worker's policy was already applied, Traefik's two pods had `10.244.x.x` addresses, and Postgres and Redis had the labels and ports the policies select.

- **AC-4:** passed. The probe from namespace `default` printed `open` for `api`, `postgres` and `redis` before, and `blocked` for all three after.
- **AC-5:** passed. After the restart both rollouts finished and `https://jobs.samuelbush.me/healthz` returned 200. The migration Job, deleted and applied again, logged `Migrations applied.` The sign-in email from `jobs@alerts.samuelbush.me` arrived in the minute it was requested.

## Dependencies

- [`worker-egress`](worker-egress.md) (PR 134, merged 2026-12-25): must be applied on the cluster first. Slice 1 also edits its Out item, so the PR touches two specs and `pnpm slice:size` exits 1. Approving this spec accepts that.
- [`kubernetes-deploy`](kubernetes-deploy.md): the manifests, labels and runbook this adds to.
- [`auth-magic-link`](auth-magic-link.md): the per-IP sign-in limit that relies on `X-Forwarded-For`.
