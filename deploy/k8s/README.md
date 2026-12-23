# Kubernetes deployment

Spec: [`docs/specs/kubernetes-deploy.md`](../../docs/specs/kubernetes-deploy.md). So far this deploys the worker only. The API, the migration Job and the full runbook come in later slices.

## Images

`.github/workflows/images.yml` publishes `ghcr.io/sam-bush-projects/job-alerts-api` and `job-alerts-worker` on every push to `main`, tagged `main` and with the commit SHA. GHCR creates new packages as private: after the first publish, set both to public in their package settings.

The manifests use `:main`. To pin a release, set the image to the commit SHA tag instead.

## Runbook

Stub: the full procedure (create the Secret, run the migration Job, apply, check) comes with slice 3. Don't run the worker against a real database before its migrations are applied.

## Check: a missing variable stops the worker (AC-10)

Comes with the runbook in spec slice 3.
