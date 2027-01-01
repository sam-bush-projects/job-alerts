# Kubernetes deployment

Spec: [`docs/specs/kubernetes-deploy.md`](../../docs/specs/kubernetes-deploy.md). This deploys the worker, the API and web, with a Job for database migrations. A human approves each deploy, and does the other steps here by hand. Run every command from the repository root.

## Images

`.github/workflows/images.yml` publishes `ghcr.io/sam-bush-projects/job-alerts-api`, `job-alerts-web` and `job-alerts-worker` on every push to `main`, tagged `main` and with the commit SHA. GHCR creates new packages as private: after a package's first publish, set it to public in its package settings. For a new package such as `job-alerts-web`, do that **before** the next deploy, or its pods can't pull the image and `/` stops answering.

To build an image locally: `docker build --target worker .` (also: `--target api` and `--target web`).

The manifests use `:main`. [Deploy a version](#deploy-a-version) sets the images of one commit instead.

## API

`api.yaml` holds the API Deployment (2 replicas, probed on `GET /healthz`), its Service (port 80 to 3001) and the Ingress for `jobs.samuelbush.me`, which sends `/auth`, `/watches`, `/unsubscribe` and `/healthz` to the API and everything else to web. `pdb.yaml` keeps one API, one web and one worker pod running during node drains.

- **Public address:** visitors reach `jobs.samuelbush.me` through a Cloudflare Tunnel (see [Public access](#public-access)). Don't point DNS at the Ingress controller or open a router port: that publishes your home IP address.
- **`APP_URL`:** in the Secret, it must be `https://jobs.samuelbush.me`, because the unsubscribe links in alert emails point at the API.
- **`TRUST_PROXY`:** the API believes `X-Forwarded-For` only from these ranges, so the per-IP sign-in limit counts each visitor, not Traefik. `api.yaml` lists the private IPv4 ranges, which covers Traefik inside the cluster. It works only if Traefik passes the header on: see [Pass visitor addresses through Traefik](#pass-visitor-addresses-through-traefik). Anyone who reaches the API pods from a private address without going through Traefik can set their own `X-Forwarded-For`, so keep the API Service `ClusterIP`.

## Web

`web.yaml` holds the dashboard's Deployment (2 replicas, probed on `GET /sign-in`) and Service (port 80 to 3000). It reads no Secret, because the browser calls the API on the same host. Its NetworkPolicy lets only Traefik connect to it.

To add web to a cluster that already runs the rest: wait for the `images` run on `main`, make `job-alerts-web` public (see [Images](#images)), do [Worker egress](#worker-egress) and [Network policies](#network-policies) if you haven't yet, then [deploy a version](#deploy-a-version) by hand, because CI can't create the new objects, and [check the dashboard](#check-the-dashboard-ac-23).

## Public access

Traffic takes this route: visitor → Cloudflare (HTTPS) → tunnel → `cloudflared` pods → Traefik → the Ingress `job-alerts-api` → the API or web. The tunnel connects outward from the cluster, so no router port is open and DNS shows Cloudflare's addresses, not yours. Cloudflare holds the certificate, so the Ingress has no `tls` section and needs no cert-manager.

The tunnel is the one that serves `samuelbush.me`. Its `cloudflared` pods run in the `portfolio` namespace and are deployed from the [portfolio repository](https://github.com/sbush92/portfolio), not from here. If they stop, both sites go offline.

To add the address, open the `portfolio` tunnel in Cloudflare Zero Trust and add a public hostname:

- **Subdomain and domain:** `jobs` and `samuelbush.me`.
- **Service:** the same as the `samuelbush.me` entry, which is Traefik's address inside the cluster over HTTP.

Cloudflare creates the DNS record. Keep it proxied.

### Pass visitor addresses through Traefik

By default Traefik replaces `X-Forwarded-For` with the address of whoever connected to it, here a `cloudflared` pod. The API would then see every visitor as that pod, and the limit of 20 sign-in links per IP per hour would be shared by everyone. Tell Traefik to trust the header from the pod network:

1. Find the pod network range, the installed Traefik chart version and any ranges Traefik already trusts. The range must contain the `cloudflared` pods' addresses:

   ```bash
   kubectl -n kube-system get cm kubeadm-config -o yaml | grep podSubnet
   kubectl -n portfolio get pods -l app=cloudflared -o wide
   helm list -A | grep -i traefik
   helm get values <release> -n <namespace>
   ```

2. Set the range on the `web` entrypoint, which the tunnel uses. This replaces the whole list, so include any range that was already there, separated by commas. Keep the same chart version, so that nothing else changes. The restart can briefly interrupt every site behind Traefik.

   ```bash
   helm repo add traefik https://traefik.github.io/charts && helm repo update traefik
   helm upgrade <release> traefik/traefik -n <namespace> --version <chart-version> --reuse-values \
     --set 'ports.web.forwardedHeaders.trustedIPs={<pod-range>}'
   ```

3. After the first deploy, request a sign-in link. It prints `{"ok":true}`:

   ```bash
   curl -sS -X POST https://jobs.samuelbush.me/auth/sign-in \
     -H 'content-type: application/json' -d '{"email":"you@example.com"}'
   ```

   Then read the newest address in the database (step 4 of [Check the deploy](#check-the-deploy-ac-9) shows how to reach it). The row must be from just now, with your public address and not one from the pod network. For IPv6 the row shows your address's /56 network (such as `2001:db8:5:100::`), because the hourly limit counts that:

   ```sql
   select created_at, request_ip from sign_in_token order by created_at desc limit 1;
   ```

If a pod address still shows, check that both Traefik's `trustedIPs` and `TRUST_PROXY` in `api.yaml` cover it.

Use the pod range only. Never set `forwardedHeaders.insecure`, which believes the header from anyone.

## Prerequisites

- `kubectl` pointed at the cluster (check with `kubectl config current-context`).
- **Postgres 18 or later** (the schema uses `uuidv7()`), with an empty database and a user that owns it, reachable from the cluster.
- **Redis**, reachable from the cluster, with `maxmemory-policy noeviction` (BullMQ needs it).
- **Public address:** `jobs.samuelbush.me` is a public hostname on the Cloudflare Tunnel, and Traefik trusts the pod network (see [Public access](#public-access)).
- **Images:** the GHCR packages are public, or the namespace has an `imagePullSecret` (step 1).
- **Resend:** the domain `alerts.samuelbush.me` is verified, and you have an API key.
- On your laptop, for `pnpm watch:add`: a checkout with Node 26 and `pnpm install` done, plus `psql`.

## First deploy

1. Create the namespace:

   ```bash
   kubectl apply -f deploy/k8s/namespace.yaml
   ```

   Only if the GHCR packages stay private: create a pull secret from a token with `read:packages`, and attach it to the namespace's default service account, which the Deployments and the Job use.

   ```bash
   read -r GHCR_USER && read -rs GHCR_TOKEN
   kubectl -n job-alerts create secret docker-registry ghcr --docker-server=ghcr.io \
     --docker-username="$GHCR_USER" --docker-password="$GHCR_TOKEN"
   kubectl -n job-alerts patch serviceaccount default -p '{"imagePullSecrets":[{"name":"ghcr"}]}'
   unset GHCR_USER GHCR_TOKEN
   ```

2. Fill in a copy of the example **outside the repository**:

   ```bash
   install -m 600 deploy/k8s/secret.example.env ~/job-alerts.env
   "$EDITOR" ~/job-alerts.env
   ```

   Don't quote values. Replace every placeholder, including:

   - `DATABASE_URL` and `REDIS_URL`: the addresses as the cluster sees them.
   - `ALERT_FROM_EMAIL=Job Alerts <jobs@alerts.samuelbush.me>`
   - `APP_URL=https://jobs.samuelbush.me`
   - `UNSUBSCRIBE_SECRET`: the output of `openssl rand -hex 32`.

3. Create or update the Secret:

   ```bash
   kubectl create secret generic job-alerts -n job-alerts \
     --from-env-file="$HOME/job-alerts.env" --dry-run=client -o yaml | kubectl apply -f -
   ```

4. Read the SQL in `packages/db/migrations`, then run the migrations. The images on GHCR must be built from the same commit of `main` as your checkout.

   ```bash
   kubectl apply -f deploy/k8s/jobs/migrate.yaml
   kubectl -n job-alerts wait --for=condition=complete job/job-alerts-migrate --timeout=270s
   kubectl -n job-alerts logs job/job-alerts-migrate
   ```

   The log ends with `Migrations applied.` If the wait times out, don't go on, and read the log at once: 300 seconds after the Job starts, Kubernetes ends it and deletes the pod with its log. The Job doesn't retry: fix the cause, then delete it with `kubectl -n job-alerts delete job job-alerts-migrate` and apply it again.

5. Start the apps. This includes the NetworkPolicies, so first read [Worker egress](#worker-egress) and [Network policies](#network-policies): check the network plugin and labels, and change the policies if Postgres or Redis runs outside the namespace or has other labels or ports.

   ```bash
   kubectl apply -k deploy/k8s
   ```

   Use `apply -k` only for this first deploy, because it puts every app back on `:main`. After it, [deploy a version](#deploy-a-version).

   Once the worker is running, save the probe scripts and set `gw` from step 2 of [Worker egress](#worker-egress), then do step 4, which checks that `home network` is blocked. Then do steps 2 (expect `blocked`) and 4 of [Network policies](#network-policies). There is no "before" result on a first deploy, so the router result counts only for a port you know is open.

## Worker egress

Spec: [`docs/specs/worker-egress.md`](../../docs/specs/worker-egress.md). `worker-egress.yaml` limits what the worker pods can connect to: cluster DNS, Postgres, Redis and public IPv4 addresses over TCP. Private addresses and all IPv6 are blocked, so a career page's host name can't lead the worker into your home network.

Do these steps before your next [deploy](#deploy-a-version), which includes the policy. The probe in steps 2 and 4 is the live check for AC-4.

1. Check that the cluster enforces NetworkPolicy. Kubernetes gives no error when it doesn't.

   ```bash
   kubectl get daemonsets -A
   ```

   Calico, Cilium, kube-router or a `kube-network-policies` controller enforce policies. Plain Flannel (only `kube-flannel-ds`) [ignores them](https://github.com/flannel-io/flannel/blob/master/Documentation/netpol.md). Then stop here: installing a controller changes the whole cluster, so decide that first.

   Check the labels and ports that the policy selects:

   ```bash
   kubectl -n job-alerts get pods --show-labels
   kubectl -n job-alerts get endpointslices
   kubectl -n kube-system get pods -l k8s-app=kube-dns
   ```

   The Postgres pod must have `app=postgres` and the Redis pod `app=redis`, and `endpointslices` must show them on ports 5432 and 6379. The last command must list the DNS pods. If Postgres or Redis runs outside the namespace or has other labels or ports, change its rule in `worker-egress.yaml` first (with the spec's table and `worker-egress.test.ts`), or the worker loses it.

2. Probe every worker pod before applying. It changes nothing. Its `home network` target is the Kubernetes API address that every pod knows, which leads to a control node.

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

   Every pod prints all four as `connected`, in any order. `home network: connected` shows that the probe can tell the difference. If `postgres`, `redis` or `internet` fails here, fix that first.

   Then probe your router (the node's default gateway). Cilium never matches `ipBlock` rules to cluster nodes by default, so it blocks the control node even if the policy's private ranges are wrong. The router is outside the cluster, so it tests those ranges.

   ```bash
   cat > ~/router-probe.js <<'JS'
   const net = require('node:net');
   for (const port of [53, 80, 443]) {
     const socket = net.connect({ host: process.argv[2], port });
     const done = (result) => { console.log(`router port ${port}: ${result}`); socket.destroy(); };
     socket.setTimeout(5000, () => done('no answer'));
     socket.once('connect', () => done('connected')).once('error', (e) => done(`failed (${e.code})`));
   }
   JS
   gw=$(ip route show default | awk '{print $3; exit}')
   for pod in $(kubectl -n job-alerts get pods -l app.kubernetes.io/component=worker -o name); do
     echo "== $pod"; kubectl -n job-alerts exec -i "$pod" -- node - "${gw:?set gw first, as in step 2}" < ~/router-probe.js
   done
   ```

   At least one router port prints `connected`. If none does, this router can't prove the change: set `gw` to the address of another device on your network that answers on one of these ports, and run the loop again. Step 4 uses the same `gw`, so stay in this terminal.

3. Apply the policy and restart the worker, because open connections can outlive a policy change:

   ```bash
   kubectl apply -f deploy/k8s/worker-egress.yaml
   kubectl -n job-alerts rollout restart deploy/job-alerts-worker
   kubectl -n job-alerts rollout status deploy/job-alerts-worker
   ```

4. List the worker pods until only the two new ones show, both `Running`:

   ```bash
   kubectl -n job-alerts get pods -l app.kubernetes.io/component=worker
   ```

   Then probe them and read their logs:

   ```bash
   for pod in $(kubectl -n job-alerts get pods -l app.kubernetes.io/component=worker -o name); do
     echo "== $pod"; kubectl -n job-alerts exec -i "$pod" -- node - < ~/egress-probe.js
     kubectl -n job-alerts exec -i "$pod" -- node - "${gw:?set gw first, as in step 2}" < ~/router-probe.js
   done
   kubectl -n job-alerts logs -l app.kubernetes.io/component=worker --prefix --tail=-1 | grep 'worker ready'
   ```

   Every pod prints `no answer` (or `failed`) for `home network` and every router port, and `postgres`, `redis` and `internet` as `connected`. The log command prints two `worker ready` lines, one per pod. If it prints fewer, wait a few seconds and run it again. If only a router port says `connected`, check the `except` list in `worker-egress.yaml`. If `home network` still says `connected`, the policy may not be enforced (step 1).

5. To undo the policy, if the worker lost a connection it needs, take two steps. If [Network policies](#network-policies) are applied, undo those first, or the worker loses every connection. First delete the policy on the cluster, which works at once:

   ```bash
   kubectl -n job-alerts delete networkpolicy job-alerts-worker-egress
   ```

   Then remove it from `kustomization.yaml` on `main` before you approve another deploy. CI can't create a deleted policy, so until then the `deploy` job fails, possibly after it has migrated and started the new version, and a run of `deploy.sh` by hand brings the policy back. That pull request must also take the policy's name out of `deployer.yaml` and change the tests that expect it.

Known limit: Kubernetes always allows traffic between a pod and its own node, so the worker can still reach services on the node it runs on. For the same reason, a worker pod on a control node can still print `home network: connected` (`kubectl -n job-alerts get pods -o wide` shows the node).

## Network policies

Spec: [`docs/specs/network-policies.md`](../../docs/specs/network-policies.md). `network-policies.yaml` blocks every connection to and from pods in `job-alerts`, then allows what the API, Postgres, Redis and the migration Job need. A pod without a rule, such as a throwaway test pod, has no network. The daily backup pod has its own rules in `backup/network-policies.yaml` (see [Backups](#backups)).

Apply [Worker egress](#worker-egress) first and check it, or the default deny cuts the worker off. Then do these steps before your next [deploy](#deploy-a-version), which includes these policies.

1. Check what the policies select:

   ```bash
   kubectl -n job-alerts get pods --show-labels
   kubectl -n job-alerts get endpointslices
   kubectl -n traefik get pods -l app.kubernetes.io/name=traefik -o wide
   kubectl -n kube-system get pods -l k8s-app=kube-dns
   ```

   The Postgres pod must have `app=postgres` and the Redis pod `app=redis`, on ports 5432 and 6379, and no other pod may need the network. Traefik's pods must be listed with `10.244.x.x` addresses (on the host network, the policy can't match them). The last command must list the DNS pods. If anything differs, change the policies first (with the spec's table and `network-policies.test.ts`).

2. Probe from another namespace (AC-4). It changes nothing:

   ```bash
   kubectl -n default run netpol-probe --rm -i --restart=Never --image=busybox:1.37 -- sh -c '
   for target in api:job-alerts-api:80 postgres:postgres:5432 redis:redis:6379; do
     IFS=: read -r name service port <<END
   $target
   END
     if nc -z -w 5 "$service.job-alerts" "$port"; then echo "$name: open"; else echo "$name: blocked"; fi
   done'
   ```

   All three print `open`. A target that is `blocked` before applying proves nothing afterwards: fix that first. `bad address` means that the name wasn't found, so that result doesn't count either.

3. Apply, then run the probe from step 2 again. All three print `blocked`:

   ```bash
   kubectl apply -f deploy/k8s/network-policies.yaml
   ```

4. Check that the app still works (AC-5). On an app still on `:main`, the restart pulls the newest image, so if `main` has a migration you haven't run, [deploy a version](#deploy-a-version) first. The migration Job runs the image that the worker runs now. Put your address in the sign-in request:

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
   kubectl -n job-alerts wait --for=condition=complete job/job-alerts-migrate --timeout=270s
   kubectl -n job-alerts logs job/job-alerts-migrate
   ```

   Both rollouts finish, `healthz` prints `200`, the sign-in email arrives within 5 minutes and the Job logs `Migrations applied.`

5. To undo, take two steps, which leave the worker's policy in place. First delete the policies on the cluster, which works at once (new connections can fail for a moment while it runs). The backup's Postgres policy goes first: it also selects Postgres, so left alone it would let only the backup pod reach the database. Once `network-policies.yaml` is on the cluster again, and not before, run `kubectl apply -k deploy/k8s/backup`: it brings that policy back, and backups fail without it.

   ```bash
   kubectl -n job-alerts delete networkpolicy job-alerts-postgres-backup --ignore-not-found
   kubectl delete -f deploy/k8s/network-policies.yaml
   ```

   Then remove the file from `kustomization.yaml` on `main` before you approve another deploy. CI can't create a deleted policy, so until then the `deploy` job fails, possibly after it has migrated and started the new version, and a run of `deploy.sh` by hand brings the policies back. That pull request must also take the policies' names out of `deployer.yaml` and change the tests that expect them.

As with the worker's policy, anything running directly on a node can still reach the pods on that node.

## Backups

Spec: [`docs/specs/database-backups.md`](../../docs/specs/database-backups.md). The CronJob in `backup/` copies the whole database to a private Cloudflare R2 bucket every day at 09:17 UTC. Each file is deleted after 28 days. Healthchecks.io emails you when a backup doesn't arrive.

Do the steps in this order. **Don't apply the folder** before `/privacy` shows the new text, the bucket has both rules and the Secret exists.

### Set up

1. Approve the deploy of the merge that added backups (see [Deploy a version](#deploy-a-version)). It puts the new privacy text live. It doesn't apply `backup/`.

2. Open `https://jobs.samuelbush.me/privacy`. It says "Last changed 30 December 2026", and under "Shared" that Cloudflare stores the backup copies.

3. Turn on R2 in the Cloudflare dashboard, under **Storage & databases** > **R2** > **Overview**. This goes through a checkout. The first 10 GB a month of Standard storage are free, and use over that is billed. Other R2 use on your account counts towards the same 10 GB.

4. Set a warning: **Manage Account** > **Billing** > **Billable Usage** > **Create budget alert**, at $1. It covers all usage-based spend on the account. It sends an email and stops nothing.

5. Create a bucket, for example `job-alerts-backups`:

   - Keep the default storage class **Standard**. The free amount doesn't cover Infrequent Access.
   - Keep the bucket private: don't turn on any public access.
   - In its **Settings** tab, under **Object lifecycle rules**, add a rule that deletes files after 28 days. Keep the default rule that ends unfinished uploads after 7 days.
   - In the same tab, under **Bucket lock rules**, add a rule that locks every file for 14 days. Nobody can delete or overwrite a file that is younger, even with a stolen key.

6. Create a key for this bucket only. On the R2 overview, choose **Manage** next to API Tokens, then **Create Account API token**. Choose **Object Read & Write** and **Apply to specific buckets only**, with your bucket. Keep the page open: you need the Access Key ID and the Secret Access Key in step 8. The endpoint is `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`.

7. Create a free account at [Healthchecks.io](https://healthchecks.io/), and a check in it. Give it a simple schedule: **Period** 1 day, **Grace Time** 3 hours. See that its email notification is on. Copy its ping address, and keep it private. The check starts watching at its first call, so go on until you have seen one.

8. Create the Secret from a file **outside the repository**:

   ```bash
   install -m 600 /dev/null ~/job-alerts-backup.env
   "$EDITOR" ~/job-alerts-backup.env
   ```

   Put these five lines in it, with your values and without quotes. `BUCKET` is the bucket's name, without a path:

   ```text
   BUCKET=<bucket name>
   RCLONE_CONFIG_R2_ENDPOINT=https://<ACCOUNT_ID>.r2.cloudflarestorage.com
   RCLONE_CONFIG_R2_ACCESS_KEY_ID=<Access Key ID>
   RCLONE_CONFIG_R2_SECRET_ACCESS_KEY=<Secret Access Key>
   HEALTHCHECK_URL=<ping address>
   ```

   ```bash
   kubectl create secret generic job-alerts-backup -n job-alerts \
     --from-env-file="$HOME/job-alerts-backup.env" --dry-run=client -o yaml | kubectl apply -f -
   kubectl -n job-alerts describe secret job-alerts-backup
   ```

   The first command prints `secret/job-alerts-backup created`. The second lists the five names, each with a size and no value. The file holds real secrets: keep it somewhere safe, or delete it with `rm ~/job-alerts-backup.env`.

### First backup (AC-5)

In a checkout of the newest `main`:

```bash
kubectl apply -k deploy/k8s/backup
kubectl -n job-alerts create job --from=cronjob/job-alerts-backup backup-first
kubectl -n job-alerts wait --for=condition=complete job/backup-first --timeout=16m
kubectl -n job-alerts logs job/backup-first --all-containers
curl -sS -o /dev/null -w '%{http_code}\n' https://jobs.samuelbush.me/healthz
```

- `apply` names a ConfigMap, the CronJob and two NetworkPolicies as `created`.
- `wait` prints `job.batch/backup-first condition met`.
- The log has `uploaded job_alerts-<UTC time>.dump (<size> bytes)`. A notice from rclone that it has no config file is harmless.
- A line that starts `upload: Healthchecks.io was not told` means that `HEALTHCHECK_URL` is missing or wrong. The backup itself is stored.
- `curl` prints `200`.
- The bucket holds one new `.dump` file of more than 0 bytes, and the check on Healthchecks.io shows a call.

If the job fails or the wait times out, read the logs at once. After 15 minutes Kubernetes ends the job, and can delete its pod with the log:

```bash
kubectl -n job-alerts get pods -l job-name=backup-first
kubectl -n job-alerts logs <pod> --all-containers
```

Fix the cause. Then delete the job, and run the lines above again:

```bash
kubectl -n job-alerts delete job backup-first
```

The deploy job never applies `backup/`. After a later change to this folder, run `kubectl apply -k deploy/k8s/backup` by hand, but never while the [network policies](#network-policies) are undone: the API and worker would lose the database.

### Test the missing-backup email (AC-7)

1. After the check has had one good call, set its **Period** to 1 minute and its **Grace Time** to 1 minute.
2. Choose **Ping Now!** on the check's page, and wait. Without this new call, the check can go down with no email, as it did in the first live test.
3. Within 10 minutes an email says that the check is down.
4. Set **Period** back to 1 day and **Grace Time** to 3 hours. If the check still shows as down, the next good backup brings it up.

### When the limit is hit

The job never lets the bucket grow over 5 GB (5,000,000,000 bytes). Over that, nothing is uploaded, the job fails, and the missing-backup email arrives. The log says `upload: <bytes> bytes stored plus <size> is over 5000000000, nothing uploaded`. Find out why the bucket grew, from the sizes and names of its files, before you change anything. Other R2 use on the account isn't counted by the job, but it counts towards the same free 10 GB.

### Restore

A restore loses everything that changed after the backup was made, such as new accounts and watches, and brings back accounts that people deleted since. People can also get some alerts a second time.

#### Drill (AC-8)

Run this on your own computer, with Docker, in an empty folder outside the repository:

```bash
mkdir -p -m 700 ~/restore && cd ~/restore
```

Download the newest good file from the R2 dashboard into this folder, and rename it to `backup.dump`. If it doesn't restore, take the one before.

```bash
docker run -d --name restore-drill --network none -e POSTGRES_USER=job_alerts \
  -e POSTGRES_HOST_AUTH_METHOD=trust postgres:18-alpine
until docker exec restore-drill pg_isready -h 127.0.0.1 -U job_alerts; do sleep 1; done
docker exec -i restore-drill pg_restore -U job_alerts -d job_alerts --exit-on-error < backup.dump
counts='select (select count(*) from "user") as users, (select count(*) from watch) as watches'
docker exec restore-drill psql -U job_alerts -d job_alerts -c "$counts"
kubectl -n job-alerts exec deploy/postgres -- psql -U job_alerts -d job_alerts -c "$counts"
docker rm -fv restore-drill && rm backup.dump
```

`pg_isready` ends with `accepting connections`, and `pg_restore` prints nothing. The two tables of `users` and `watches` match, apart from changes made since the backup. The last line deletes the throwaway database and the file. If a command fails, run `docker rm -fv restore-drill` before you try again. If Docker says `permission denied`, the `until` line never ends: stop it with Ctrl+C, and put `sudo` before every `docker`.

#### Live restore (not tried yet)

This replaces the live database. The old one is kept until you have checked the new one. Don't approve a deploy until you are done, because a deploy starts the apps again.

1. Do the drill first. It deletes its file, so download the same file again as `~/restore/backup.dump`. Then go back to your checkout of the newest `main`.

2. Pause the backups, then stop the API and the worker. The site is down until step 6.

   ```bash
   kubectl -n job-alerts patch cronjob job-alerts-backup -p '{"spec":{"suspend":true}}'
   kubectl -n job-alerts scale deploy/job-alerts-api deploy/job-alerts-worker --replicas=0
   kubectl -n job-alerts wait --for=delete pod -l 'app.kubernetes.io/component in (api,worker)' --timeout=120s
   ```

3. Restore into a new database:

   ```bash
   kubectl -n job-alerts exec deploy/postgres -- createdb -U job_alerts job_alerts_restored
   kubectl -n job-alerts exec -i deploy/postgres -- pg_restore -U job_alerts -d job_alerts_restored --exit-on-error < ~/restore/backup.dump
   counts='select (select count(*) from "user") as users, (select count(*) from watch) as watches'
   kubectl -n job-alerts exec deploy/postgres -- psql -U job_alerts -d job_alerts_restored -c "$counts"
   ```

   `pg_restore` prints nothing, and the counts are those of the drill. If not, stop here: the live database is unchanged. Delete the new one with `kubectl -n job-alerts exec deploy/postgres -- dropdb -U job_alerts job_alerts_restored`, then do step 6.

4. Swap the names. Each command prints `ALTER DATABASE`:

   ```bash
   kubectl -n job-alerts exec deploy/postgres -- psql -U job_alerts -d postgres -v ON_ERROR_STOP=1 \
     -c 'alter database job_alerts rename to job_alerts_old' \
     -c 'alter database job_alerts_restored rename to job_alerts'
   ```

   If one says that the database is being accessed by other users, close your `psql` sessions and port-forwards. If only the first rename worked, run the command again with only the second `-c`.

5. Run the migrations, in case the file is older than the newest one. The log ends with `Migrations applied.`

   ```bash
   image=$(kubectl -n job-alerts get deploy job-alerts-worker -o jsonpath='{.spec.template.spec.containers[0].image}')
   kubectl -n job-alerts delete job job-alerts-migrate --ignore-not-found
   sed "s|image: .*job-alerts-worker:main$|image: ${image:?}|" deploy/k8s/jobs/migrate.yaml | kubectl apply -f -
   kubectl -n job-alerts wait --for=condition=complete job/job-alerts-migrate --timeout=270s
   kubectl -n job-alerts logs job/job-alerts-migrate
   ```

6. Start the apps and the backups again. Both rollouts finish and `curl` prints `200`:

   ```bash
   kubectl -n job-alerts scale deploy/job-alerts-api deploy/job-alerts-worker --replicas=2
   kubectl -n job-alerts rollout status deploy/job-alerts-api
   kubectl -n job-alerts rollout status deploy/job-alerts-worker
   kubectl -n job-alerts patch cronjob job-alerts-backup -p '{"spec":{"suspend":false}}'
   curl -sS -o /dev/null -w '%{http_code}\n' https://jobs.samuelbush.me/healthz
   ```

7. Sign in and check your watches. To go back to the old database, do step 2, swap the names back and do step 6:

   ```bash
   kubectl -n job-alerts exec deploy/postgres -- psql -U job_alerts -d postgres -v ON_ERROR_STOP=1 \
     -c 'alter database job_alerts rename to job_alerts_restored' \
     -c 'alter database job_alerts_old rename to job_alerts'
   ```

   Once you are sure that the restored one is right, delete the old database and the file:

   ```bash
   kubectl -n job-alerts exec deploy/postgres -- dropdb -U job_alerts job_alerts_old
   rm ~/restore/backup.dump
   ```

### Stop the backups

```bash
kubectl delete -k deploy/k8s/backup
```

Then pause the check on Healthchecks.io, or it emails you. The Secret, the key and the bucket stay. The files in the bucket are still deleted after 28 days.

## Check the deploy (AC-9)

1. The API pods become Ready:

   ```bash
   kubectl -n job-alerts rollout status deploy/job-alerts-api
   kubectl -n job-alerts get pods -l app.kubernetes.io/component=api
   ```

2. Both worker pods log `worker ready` (two lines, one per pod):

   ```bash
   kubectl -n job-alerts rollout status deploy/job-alerts-worker
   kubectl -n job-alerts logs -l app.kubernetes.io/component=worker --prefix --tail=-1 | grep 'worker ready'
   ```

3. The API answers through the Ingress. This prints `200`:

   ```bash
   curl -sS -o /dev/null -w '%{http_code}\n' https://jobs.samuelbush.me/healthz
   ```

4. Reach the cluster's database on `localhost`. `pnpm watch:add` refuses any other host. Leave the port-forward running in a second terminal:

   ```bash
   # Postgres inside the cluster:
   kubectl -n <postgres-namespace> port-forward svc/<postgres-service> 5433:5432
   # Postgres outside the cluster, reachable from your laptop:
   socat TCP-LISTEN:5433,bind=127.0.0.1,fork,reuseaddr TCP:<database-host>:5432
   ```

   Stop a local `docker compose` Postgres first, because it uses the same port. Then enter the same URL as in the Secret, with the host and port changed to `localhost:5433`, and add a watch with a keyword that matches a posting already on the page:

   ```bash
   read -rs DATABASE_URL && export DATABASE_URL
   pnpm watch:add you@example.com <career-page-url> --include engineer
   ```

5. The first check, within a minute, records the postings already there and sends nothing. Wait until this shows a `baselined_at`, using the watch id that `watch:add` printed:

   ```bash
   psql "$DATABASE_URL" -c "select status, baselined_at, last_posting_count, last_error from watch where id = '<watch-id>'"
   ```

6. Get a new matching posting. A watch is checked every 30 minutes, so also make it due now. If you can publish a posting on the page yourself, do that and run only the `update`. Otherwise, the `delete` makes the worker forget one matching posting of this test watch, so it counts as new. The `\\mengineer\\M` pattern matches `--include engineer` from step 4; change both together:

   ```bash
   psql "$DATABASE_URL" -c "delete from posting where id = (select id from posting where watch_id = '<watch-id>' and title ~* '\\mengineer\\M' order by last_seen_at desc limit 1)"
   psql "$DATABASE_URL" -c "update watch set last_checked_at = null, etag = null, last_modified = null, content_hash = null where id = '<watch-id>'"
   ```

   An email from `jobs@alerts.samuelbush.me` arrives within 5 minutes. Then stop the port-forward and `unset DATABASE_URL`.

## Check the dashboard (AC-23)

1. Open `https://jobs.samuelbush.me/` in a private window. It lands on `/sign-in`.
2. Sign in through the emailed link. It lands on `/`.
3. Add a watch. Within 2 minutes its label is no longer "First check due".
4. `curl https://jobs.samuelbush.me/healthz` still answers `{"status":"ok"}`.
5. Open the unsubscribe link of an old alert email. The API's page still appears.

## Deploy a version

Before the first deploy, follow [Worker egress](#worker-egress), then [Network policies](#network-policies), because a deploy includes the policies. If Postgres or Redis runs outside the namespace or has other labels or ports, change its rule on `main` first.

Each push to `main` starts an `images` workflow run. When it has published the images, its `deploy` job waits for approval. Nothing on the cluster changes until then.

A merge that changes nothing on the cluster, such as docs or tests only, doesn't ask: the `changed` job prints `nothing to deploy`, and `deploy` is skipped. A docs merge still asks when the last deploy failed, was rejected or is still open. The `changed` log says why it deploys.

1. If this merge, or any merge since the last successful deploy, adds a migration, read its SQL in `packages/db/migrations`. One deploy can carry several merges.
2. Open the run under the repository's **Actions** tab, choose **Review deployments**, select `production`, then **Approve and deploy**.

To leave the cluster as it is, choose **Reject** instead. A deploy that isn't approved within 30 days fails and changes nothing. If several deploys wait, approve or reject the older one first.

The job runs `deploy/k8s/deploy.sh`. It runs the migration Job and applies the Kustomization with the images of that commit, then waits for the rollouts and `/healthz`. It exits 1 at the first failure.

Keep Cloudflare's **Bot Fight Mode** off for `samuelbush.me`. It challenges GitHub's runners, so the `/healthz` check fails and the job is red, although the new version runs.

You can also run the script yourself, but not while a `deploy` job runs, because nothing keeps the two apart. On the control node, in a clean checkout with full history (not a shallow clone):

1. Get the newest `main`, and wait until its images are published:

   ```bash
   git fetch origin && git switch --detach origin/main
   ```

2. Read the SQL of any new migration in `packages/db/migrations`.
3. Deploy:

   ```bash
   deploy/k8s/deploy.sh
   ```

After a failed migration, read the log, then delete the Job before the next try:

```bash
kubectl -n job-alerts logs job/job-alerts-migrate
kubectl -n job-alerts delete job job-alerts-migrate
```

A migration that isn't done after 270 seconds fails the deploy too. At 300 seconds Kubernetes ends the Job and deletes its pod with the log, so read the log at once. Find out why it was slow before the next try.

Then re-run the failed job in GitHub, which asks for approval again, or run the script again.

To go back, revert the change on `main` and approve that deploy. In an emergency, `kubectl -n job-alerts rollout undo deploy/job-alerts-<api|web|worker>` restores the previous version until the next deploy, so don't approve a deploy before the revert has merged. Reject any deploy that still waits from before the revert.

After changing the Secret (step 3 of the first deploy), restart the Deployments, because running pods keep the old values:

```bash
kubectl -n job-alerts rollout restart deploy/job-alerts-worker deploy/job-alerts-api deploy/job-alerts-web
```

## Check: a broken worker keeps the old one running

This is the live check for AC-8 of [`auto-deploy`](../../docs/specs/auto-deploy.md). Do it only while no `deploy` job runs or waits to be approved.

1. Set the worker to an image tag that doesn't exist. It prints `deployment.apps/job-alerts-worker image updated`:

   ```bash
   kubectl -n job-alerts set image deploy/job-alerts-worker worker=ghcr.io/sam-bush-projects/job-alerts-worker:no-such-tag
   ```

2. Wait for the rollout. After a minute it ends with `error: timed out waiting for the condition`:

   ```bash
   kubectl -n job-alerts rollout status deploy/job-alerts-worker --timeout=60s
   ```

3. The two old pods are still `1/1 Running`, and one new pod shows `ErrImagePull` or `ImagePullBackOff`. The API still prints `200`:

   ```bash
   kubectl -n job-alerts get pods -l app.kubernetes.io/component=worker
   curl -sS -o /dev/null -w '%{http_code}\n' https://jobs.samuelbush.me/healthz
   ```

4. Undo it. The first command prints `deployment.apps/job-alerts-worker rolled back`, and the second ends with `successfully rolled out`:

   ```bash
   kubectl -n job-alerts rollout undo deploy/job-alerts-worker
   kubectl -n job-alerts rollout status deploy/job-alerts-worker
   ```

## CI access

Spec: [`docs/specs/auto-deploy.md`](../../docs/specs/auto-deploy.md). This gives the deploy job limited access to the cluster. The `deploy` job in `.github/workflows/images.yml` uses it (see [Deploy a version](#deploy-a-version)).

The state of each step is in [`docs/setup.md`](../../docs/setup.md). To set up again, finish the reviewer and the branch limit in step 5 before you add the secret: once the secret exists, a merge deploys without approval unless `production` has a required reviewer. Do [Web](#web) and [Network policies](#network-policies) first, because CI may change those objects but not create them.

1. On the control node, in a clean checkout of `main`, check that the running pods meet the new Pod Security level:

   ```bash
   kubectl label --dry-run=server --overwrite namespace job-alerts pod-security.kubernetes.io/enforce=baseline
   ```

   A warning names each pod that doesn't meet the level: stop and fix these first. Then apply the label and the access:

   ```bash
   kubectl apply -f deploy/k8s/namespace.yaml -f deploy/k8s/deployer.yaml
   ```

2. Build a kubeconfig from the token Secret. It uses the API server's address, because `k8s.samuelbush.me` is only in the home network's DNS and GitHub's runner can't look it up. `tls-server-name` keeps the certificate check on that name. The heredoc keeps the token off every command line. Don't use `kubectl create token`, because that token expires.

   ```bash
   (
     umask 077
     ca=$(kubectl -n job-alerts get secret job-alerts-deployer-token -o jsonpath='{.data.ca\.crt}')
     token=$(kubectl -n job-alerts get secret job-alerts-deployer-token -o jsonpath='{.data.token}' | base64 -d)
     cat > ~/job-alerts-ci.kubeconfig <<EOF
   apiVersion: v1
   kind: Config
   clusters:
     - name: job-alerts
       cluster:
         server: https://192.168.86.200:6443
         tls-server-name: k8s.samuelbush.me
         certificate-authority-data: ${ca:?}
   users:
     - name: job-alerts-deployer
       user:
         token: ${token:?}
   contexts:
     - name: job-alerts
       context:
         cluster: job-alerts
         user: job-alerts-deployer
         namespace: job-alerts
   current-context: job-alerts
   EOF
   )
   ```

3. Check it. The first command prints one `(server dry run)` line per object and changes nothing. `Forbidden` means that an object doesn't exist on the cluster yet, or that `deployer.yaml` doesn't name it. The other two print `no`. If the node can't reach `192.168.86.200`, run these on a machine in the tailnet, with the file and this checkout.

   ```bash
   kubectl --kubeconfig ~/job-alerts-ci.kubeconfig apply -k deploy/k8s --dry-run=server
   kubectl --kubeconfig ~/job-alerts-ci.kubeconfig -n job-alerts auth can-i get secrets
   kubectl --kubeconfig ~/job-alerts-ci.kubeconfig -n job-alerts auth can-i delete pods
   ```

4. Create the Tailscale login for the deploy job. It stores no secret: GitHub signs a token for each job, and Tailscale checks it. Open <https://console.tailscale.com/admin/settings/trust-credentials>, choose **Credential**, then **OpenID Connect**, and enter:

   | Field        | Value                                                                           |
   | ------------ | ------------------------------------------------------------------------------- |
   | Issuer       | GitHub Actions                                                                  |
   | Subject      | `repo:sam-bush-projects@368335401/job-alerts@1483018989:environment:production` |
   | Custom claim | `ref` = `refs/heads/main`                                                       |
   | Scope        | **Keys > Auth Keys > Write** only, with the tag `tag:ci`                        |

   Choose **Generate credential**. The client ID and audience it shows are not secrets: they stand in the `deploy` job in `images.yml`, so a new identity needs a pull request. This repository needs its own identity, not Portfolio's. The tag and its access to the API server exist already, from Portfolio.

   If `tailscale up` fails with `creating authkey: Status: 404`, the identity has the wrong scope: it must list `auth_keys`, not `oauth_keys`. If a deploy fails at the Tailscale step because the subject doesn't match, change the subject to GitHub's older format, `repo:sam-bush-projects/job-alerts:environment:production`, and re-run the failed job. A re-run of a commit from before this login uses that commit's workflow, so it always fails there.

5. Create the GitHub environment `production`, as Sam. Agents never do this step: `guard-merge` denies it. Create the environment first and add the secret last.

   Without `gh`, as on the control node, use [Settings > Environments](https://github.com/sam-bush-projects/job-alerts/settings/environments) > `production`. Turn on **Required reviewers** with `sbush92`, leave **Prevent self-review** off and save. Under **Deployment branches and tags**, choose **Selected branches and tags** and add only `main`: **Protected branches only** may let every branch deploy. Reload the page and check both. Then add the environment secret `KUBECONFIG` with the contents of `~/job-alerts-ci.kubeconfig`, and delete that file.

   With `gh`, copy `~/job-alerts-ci.kubeconfig` to that machine and run the commands below. Only `main` may use it, and Sam (`sbush92`, whose id `gh api users/sbush92 --jq .id` prints) must approve each deploy:

   ```bash
   gh api -X PUT repos/sam-bush-projects/job-alerts/environments/production --input - <<'EOF'
   {
     "prevent_self_review": false,
     "reviewers": [{ "type": "User", "id": 35627500 }],
     "deployment_branch_policy": { "protected_branches": false, "custom_branch_policies": true }
   }
   EOF
   gh api -X POST repos/sam-bush-projects/job-alerts/environments/production/deployment-branch-policies \
     -f name=main -f type=branch
   ```

   Check both before you add a secret:

   ```bash
   gh api repos/sam-bush-projects/job-alerts/environments/production \
     --jq '.protection_rules[] | select(.type == "required_reviewers") | {reviewers: [.reviewers[].reviewer.login], prevent_self_review}'
   gh api repos/sam-bush-projects/job-alerts/environments/production/deployment-branch-policies \
     --jq '[.branch_policies[].name]'
   ```

   The first prints `{"prevent_self_review":false,"reviewers":["sbush92"]}` and the second `["main"]`. If not, stop here.

   Then add the secret:

   ```bash
   gh secret set KUBECONFIG --env production -R sam-bush-projects/job-alerts < ~/job-alerts-ci.kubeconfig
   gh secret list --env production -R sam-bush-projects/job-alerts
   ```

   The list names `KUBECONFIG`. Then run `rm ~/job-alerts-ci.kubeconfig` on every machine that has the file.

To revoke the access, delete the token Secret:

```bash
kubectl -n job-alerts delete secret job-alerts-deployer-token
```

Applying `deployer.yaml` again makes a new token. Then redo steps 2 and 3, and set the `KUBECONFIG` secret again (step 5).

A pull request that adds an object to the Kustomization needs one more step. Before the merge, a human applies the updated `deployer.yaml` and creates the new object once.

## Check: a missing variable stops the worker (AC-10)

Run this after the first deploy. The worker is down while you run it.

1. Stop the worker, and replace the Secret with a test copy that has no `RESEND_API_KEY`:

   ```bash
   kubectl -n job-alerts scale deploy/job-alerts-worker --replicas=0
   (umask 077 && grep -v '^RESEND_API_KEY=' ~/job-alerts.env > ~/job-alerts-test.env)
   kubectl create secret generic job-alerts -n job-alerts \
     --from-env-file="$HOME/job-alerts-test.env" --dry-run=client -o yaml | kubectl apply -f -
   ```

2. Start the worker:

   ```bash
   kubectl -n job-alerts scale deploy/job-alerts-worker --replicas=2
   ```

3. Check the worker once its pods show `CrashLoopBackOff` (before the first restart the exit code is under `state`, not `lastState`). The exit code is `1`, and the log is `Invalid or missing environment variables: RESEND_API_KEY`, with no value of any variable:

   ```bash
   kubectl -n job-alerts get pods -l app.kubernetes.io/component=worker
   kubectl -n job-alerts get pods -l app.kubernetes.io/component=worker \
     -o jsonpath='{.items[*].status.containerStatuses[0].lastState.terminated.exitCode}'
   kubectl -n job-alerts logs deploy/job-alerts-worker
   ```

4. Check the API. While the worker crash-loops, both API pods are still Ready (`1/1`):

   ```bash
   kubectl -n job-alerts get pods -l app.kubernetes.io/component=api
   ```

5. Stop the worker, put the full Secret back, start it again and delete the test file:

   ```bash
   kubectl -n job-alerts scale deploy/job-alerts-worker --replicas=0
   kubectl create secret generic job-alerts -n job-alerts \
     --from-env-file="$HOME/job-alerts.env" --dry-run=client -o yaml | kubectl apply -f -
   kubectl -n job-alerts scale deploy/job-alerts-worker --replicas=2
   rm ~/job-alerts-test.env
   ```

`~/job-alerts.env` holds your real secrets. Keep it somewhere safe, or delete it.
