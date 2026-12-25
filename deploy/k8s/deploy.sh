#!/usr/bin/env bash
# Deploys the checked-out commit: migrate, apply, wait, check (docs/specs/auto-deploy.md).
set -euo pipefail

apps=(api web worker)
registry=ghcr.io/sam-bush-projects
ns=job-alerts
job=job-alerts-migrate
health=https://jobs.samuelbush.me/healthz
logs="kubectl -n $ns logs job/$job"

fail() {
  echo "deploy: $*" >&2
  exit 1
}

root=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P) || fail "cannot find the repository"
cd "$root" || fail "cannot enter the repository"

# The manifests must be those of the commit whose images get deployed.
dirty=$(git status --porcelain --untracked-files=all -- deploy/k8s) || fail "git status failed"
[[ -z $dirty ]] || fail "uncommitted changes under deploy/k8s"
head=$(git rev-parse HEAD) || fail "cannot read the checked-out commit"

for app in "${apps[@]}"; do
  image=$(kubectl -n "$ns" get deploy "job-alerts-$app" --ignore-not-found \
    -o 'jsonpath={.spec.template.spec.containers[0].image}') || fail "cannot read the image of $app"
  tag=${image##*:}
  # A tag such as main, a digest or no Deployment yet says nothing about which commit runs.
  [[ $image != *@* && $tag =~ ^[0-9a-f]{64}$ && $tag != "$head" ]] || continue
  git cat-file -e "$tag^{commit}" 2>/dev/null ||
    fail "$app runs commit $tag, which this clone doesn't know: run git fetch"
  if git merge-base --is-ancestor "$head" "$tag"; then
    fail "a newer commit is already deployed ($app runs $tag)"
  else
    [[ $? == 1 ]] || fail "cannot compare $head with $tag"
  fi
done

failed=$(kubectl -n "$ns" get job "$job" --ignore-not-found \
  -o 'jsonpath={.status.conditions[?(@.type=="Failed")].status}') || fail "cannot read the last migration Job"
[[ $failed != True ]] ||
  fail "the last migration failed: read '$logs', then run 'kubectl -n $ns delete job $job'"

# Written before anything changes, so a failure here leaves the cluster as it was.
overlay=$(mktemp -d "$root/deploy/.overlay.XXXXXX") || fail "cannot create the overlay directory"
trap 'rm -rf "$overlay"' EXIT
{
  printf '%s\n' 'apiVersion: kustomize.config.k8s.io/v1beta1' 'kind: Kustomization' \
    'resources:' '  - ../k8s' 'images:'
  for app in "${apps[@]}"; do
    printf "  - name: %s\n    newTag: '%s'\n" "$registry/job-alerts-$app" "$head"
  done
} >"$overlay/kustomization.yaml" || fail "cannot write the overlay"

# Foreground: returns only when the old pod is gone, so two migrations never run side by side.
kubectl -n "$ns" delete job "$job" --ignore-not-found --cascade=foreground --timeout=60s ||
  fail "cannot delete the old migration Job"
worker=$registry/job-alerts-worker
manifest=$(sed "s|\(image: $worker\):main\$|\1:$head|" deploy/k8s/jobs/migrate.yaml) ||
  fail "cannot read the migration Job manifest"
grep -qF "image: $worker:$head" <<<"$manifest" || fail "cannot set the image of the migration Job"
kubectl -n "$ns" create -f - <<<"$manifest" || fail "cannot create the migration Job"
if ! kubectl -n "$ns" wait --for=condition=complete "job/$job" --timeout=270s; then
  # The log itself stays on the cluster: it can hold an email address.
  kubectl -n "$ns" get pods -l "job-name=$job" || true
  fail "the migration did not complete: read '$logs'"
fi

kubectl apply -k "$overlay" || fail "cannot apply the Kustomization"

for app in "${apps[@]}"; do
  kubectl -n "$ns" rollout status "deploy/job-alerts-$app" --timeout=300s ||
    fail "the rollout of $app did not finish"
done

# 12 tries, 5 seconds apart.
for try in {1..12}; do
  code=$(curl -sS --max-time 5 -o /dev/null -w '%{http_code}' "$health") || code=
  if [[ $code == 200 ]]; then
    echo "deploy: $head is live"
    exit 0
  fi
  [[ $try == 12 ]] || sleep 5 || fail "interrupted while checking $health"
done
fail "$health did not answer 200"
