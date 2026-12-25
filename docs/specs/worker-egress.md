---
status: approved # draft | approved | implemented | superseded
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
- Policies for the API, Postgres, Redis and the migration Job: not planned. None of them fetches URLs that users give.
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

To undo the policy: `kubectl -n job-alerts delete networkpolicy job-alerts-worker-egress`.

## Slices

| #   | ACs                    | What ships                                                                                                  | Est. core lines |
| --- | ---------------------- | ----------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4 | Walking skeleton: the policy in the Kustomization, its checks and the runbook section, then the live check. | 250             |

## Open questions

Sam approved the spec on 2026-12-25 with the defaults.

- [x] 1. Does the cluster's network plugin enforce NetworkPolicy? Default: a human checks it with `kubectl get daemonsets -A`. If it is plain Flannel, a human first adds the policy controller that Flannel documents (`kube-network-policies`), and this policy isn't applied until AC-4's probe can pass. The answer for Sam's cluster is not known yet; it doesn't change what ships.
- [x] 2. Should the worker reach public sites only on ports 80 and 443? Default: no, every TCP port, so a career page on another port keeps working.

## Dependencies

- `kubernetes-deploy` (implemented): the worker Deployment, the Kustomization and the runbook this adds to.
- `page-fetching` (implemented): Decision 11 records the gap, and gains a line pointing here in slice 1. Its address check stays as the first line of defence.
