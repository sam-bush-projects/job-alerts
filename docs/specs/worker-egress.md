---
status: implemented # draft | approved | implemented | superseded
phase: MVP # Foundations | MVP | v1 | Mobile and polish | Later
packages: [worker, harness]
---

# Worker egress

## Problem

Users give the worker URLs to fetch, and the worker runs inside Sam's home network. `page-fetching` refuses a host that resolves to a private address, but the connection looks the name up again, so a hostile domain can answer with a public address first and a private one second (DNS rebinding, `page-fetching` Decision 11). A Kubernetes NetworkPolicy on the worker blocks private addresses at the network, whatever DNS says. Sam asked for it on 2026-12-25. It hardens the deployment in the plan's Hosting row (`job-notification-app-project-plan.md`).

## Scope

**In:**

- One egress NetworkPolicy for the worker pods, in the Kustomization.
- A check that its blocked ranges stay equal to the worker's own list in `apps/worker/src/fetch/url-guard.ts`.
- A runbook section in `deploy/k8s/README.md`: check that the cluster enforces policies, apply, verify, undo.

**Out (and where it goes instead):**

- Pinning the connection to the checked address in the worker: stays in v1 (`page-fetching` Decision 11).
- The worker's own node. Kubernetes always allows traffic between a pod and the node it runs on, whatever the policy says, so a rebinding attack could still reach a service on that node. Pinning (v1) closes this.
- The home connection's public IP address. It isn't a private range, so the policy allows it. It changes, and it doesn't belong in a public repo. Not planned.
- Policies for the API, Postgres, Redis and the migration Job: see [`network-policies`](network-policies.md).
- Installing or changing the cluster's network plugin: a human step (open question 1).

## Behaviour

`deploy/k8s/worker-egress.yaml` holds one NetworkPolicy, `job-alerts-worker-egress`, that selects the worker pods. Once it selects them, only these connections out are allowed:

| To                                                                     | Ports           | Why                     |
| ---------------------------------------------------------------------- | --------------- | ----------------------- |
| Pods labelled `k8s-app: kube-dns` in namespace `kube-system`           | UDP and TCP 53  | Name lookups            |
| Pods labelled `app: postgres` in the same namespace                    | TCP 5432        | `DATABASE_URL`          |
| Pods labelled `app: redis` in the same namespace                       | TCP 6379        | `REDIS_URL`             |
| `0.0.0.0/0` except the private and local IPv4 ranges in `url-guard.ts` | TCP, every port | Career pages and Resend |

- The Postgres and Redis labels are the ones on Sam's cluster. If either runs elsewhere, its rule must change first, or the worker loses it.
- There is no IPv6 rule, so all IPv6 is blocked. Devices on a home network often have public IPv6 addresses, so no list of private ranges could cover them.
- Career pages keep working on any port, as today.
- The policy limits only connections the worker opens. It has no ingress rules, and the API and the migration Job are not selected.

A NetworkPolicy does nothing unless the cluster's network plugin enforces it, and Kubernetes gives no error when it doesn't. Plain Flannel doesn't enforce it. So AC-4 tests a real connection before and after, from every worker pod, because each node enforces the policy for its own pods.

## Acceptance criteria

Test file: `packages/harness/src/worker-egress.test.ts`

- **AC-1:** Given `deploy/k8s/worker-egress.yaml`, when it is parsed, then it is one NetworkPolicy in namespace `job-alerts` with `policyTypes: [Egress]`, listed in `kustomization.yaml`, whose selector matches the worker Deployment's pod labels and not those of the API Deployment or the migration Job.
- **AC-2:** Given the policy's egress rules, when they are parsed, then there are exactly four, equal to the table above, and none has an empty `to` or an IPv6 range.
- **AC-3:** Given the IPv4 ranges in `apps/worker/src/fetch/url-guard.ts`, when they are compared with the `except` list of the `0.0.0.0/0` rule, then the two sets are equal, and the set holds at least `10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16` and `169.254.0.0/16`.
- **AC-4:** Given the policy is applied on a cluster whose network plugin enforces it, when the probe below runs in every worker pod, then `home network` prints `no answer` or `failed`, and `postgres`, `redis` and `internet` print `connected`. Before the policy, `home network` prints `connected`, which proves the probe can tell the difference. After a worker restart, both pods log `worker ready`. Manual: run by a human on the control node, with the same commands in `deploy/k8s/README.md`.

The probe for AC-4 changes nothing. Its `home network` target is the Kubernetes API address that every pod knows, which leads to a control node on the home network:

```bash
cat > ~/egress-probe.js <<'JS'
const net = require('node:net');
const { KUBERNETES_SERVICE_HOST: host, KUBERNETES_SERVICE_PORT: port } = process.env;
const targets = [['home network', host, port], ['postgres', 'postgres', 5432], ['redis', 'redis', 6379], ['internet', 'api.resend.com', 443]];
for (const [name, host, port] of targets) {
  const socket = net.connect({ host, port: Number(port) });
  const done = (result) => { console.log(`${name}: ${result}`); socket.destroy(); };
  socket.setTimeout(5000, () => done('no answer'));
  socket.once('connect', () => done('connected')).once('error', (e) => done(`failed (${e.code})`));
}
JS
for pod in $(kubectl -n job-alerts get pods -l app.kubernetes.io/component=worker -o name); do
  echo "== $pod"; kubectl -n job-alerts exec -i "$pod" -- node - < ~/egress-probe.js
done
```

To undo the policy: `kubectl -n job-alerts delete networkpolicy job-alerts-worker-egress`. Then remove `worker-egress.yaml` from `kustomization.yaml` on `main` before anyone approves another deploy: the deploy job can't create a deleted policy, so until then its deploys fail.

## Slices

| #   | ACs                    | What ships                                                                                                  | Est. core lines |
| --- | ---------------------- | ----------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4 | Walking skeleton: the policy in the Kustomization, its checks and the runbook section, then the live check. | 250             |

## Open questions

Sam approved the spec on 2026-12-25 with the defaults.

- [x] 1. Does the cluster's network plugin enforce NetworkPolicy? Default: a human checks it with `kubectl get daemonsets -A`. If it is plain Flannel, a human first adds the policy controller that Flannel documents (`kube-network-policies`), and this policy isn't applied until AC-4's probe can pass. Answer (2026-12-25): the cluster runs Cilium in its `default` policy mode, which enforces it.
- [x] 2. Should the worker reach public sites only on ports 80 and 443? Default: no, every TCP port, so a career page on another port keeps working.

## Live procedure results

Run by Sam on 2026-12-25 UTC (about 20:05) on the control node, with the policy as merged in #134 (`b91cde5`).

- **AC-4:** passed. The cluster runs Cilium (`enable-policy: default`, `policy-cidr-match-mode` unset). The Postgres, Redis and `kube-dns` pods had the labels and ports the policy selects.
  - Before, the probe printed `connected` for all four targets in both worker pods.
  - The policy was applied with `kubectl apply -f` on the merged file's raw GitHub URL, and the worker was restarted with `kubectl -n job-alerts rollout restart deploy/job-alerts-worker`.
  - After, in both new pods, `home network` printed `no answer`, and `postgres`, `redis` and `internet` printed `connected`. Both pods logged `worker ready`.
  - **Added check, the home router.** By default, Cilium never matches an `ipBlock` rule to a cluster node, so it would block the `home network` target, a control node, even without the `except` list. A second probe from the same pods (`~/router-probe.js` in `deploy/k8s/README.md`, Worker egress, step 2) therefore connected to the control node's default gateway, which is outside the cluster. Before: ports 53 and 80 `connected`, 443 refused. After: `no answer` on all three. This shows that a private address outside the cluster is blocked. AC-3 covers the full list of ranges.

## Dependencies

- `kubernetes-deploy` (implemented): the worker Deployment, the Kustomization and the runbook this adds to.
- `page-fetching` (implemented): Decision 11 records the gap, and gains a line pointing here in slice 1. Its address check stays as the first line of defence.
