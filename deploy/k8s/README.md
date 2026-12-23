# Kubernetes deployment

Spec: [`docs/specs/kubernetes-deploy.md`](../../docs/specs/kubernetes-deploy.md). So far this deploys the worker and the API. The migration Job and the full runbook come in a later slice.

## Images

`.github/workflows/images.yml` publishes `ghcr.io/sam-bush-projects/job-alerts-api` and `job-alerts-worker` on every push to `main`, tagged `main` and with the commit SHA. GHCR creates new packages as private: after the first publish, set both to public in their package settings.

The manifests use `:main`. To pin a release, set the image to the commit SHA tag instead.

## API

`api.yaml` holds the API Deployment (2 replicas, probed on `GET /healthz`), its Service (port 80 to 3001) and an Ingress for `jobs.samuelbush.me`. `pdb.yaml` keeps one API pod and one worker pod running during node drains.

- **DNS and TLS:** point `jobs.samuelbush.me` at your Ingress controller. TLS is yours to add: with cert-manager, uncomment the annotation and the `tls` block on the Ingress and name your issuer.
- **`APP_URL`:** in the Secret, it must be `https://jobs.samuelbush.me`, because the unsubscribe links in alert emails point at the API.
- **`TRUST_PROXY`:** the API believes `X-Forwarded-For` only from these ranges, so the per-IP sign-in limit counts each visitor, not the Ingress controller. `api.yaml` lists the private IPv4 ranges, which covers a controller inside the cluster. If a load balancer with a public IP sits in front, add its range too. Anyone who reaches the pods from a private address without going through the Ingress can set their own `X-Forwarded-For`, so keep the API Service `ClusterIP`. If the controller's Service uses `externalTrafficPolicy: Cluster`, it may see node IPs instead of visitors; set it to `Local`, or turn on the controller's real-IP (PROXY protocol) settings.

## Runbook

Stub: the full procedure (create the Secret, run the migration Job, apply, check) comes with slice 3. Don't run the worker against a real database before its migrations are applied.

## Check: a missing variable stops the worker (AC-10)

Comes with the runbook in spec slice 3.
