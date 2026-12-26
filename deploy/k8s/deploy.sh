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

# The only clock: every time limit counts in these seconds.
now() { date +%s; }
# Status only, never the log: it can hold an email address, and these logs are public.
migration_fail() {
  kubectl -n "$ns" get pods -l "job-name=$job" --request-timeout=10s || true
  fail "$*"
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
  migration_fail "cannot delete the old migration Job within 60 s: read '$logs'"
worker=$registry/job-alerts-worker
manifest=$(sed "s|\(image: $worker\):main\$|\1:$head|" deploy/k8s/jobs/migrate.yaml) ||
  fail "cannot read the migration Job manifest"
grep -qF "image: $worker:$head" <<<"$manifest" || fail "cannot set the image of the migration Job"
kubectl -n "$ns" create -f - <<<"$manifest" || fail "cannot create the migration Job"
# Polled, because `kubectl wait` for completion sits out its whole timeout when the Job fails.
deadline=$(($(now) + 270))
while true; do
  types=$(kubectl -n "$ns" get job "$job" --request-timeout=10s \
    -o 'jsonpath={.status.conditions[?(@.status=="True")].type}') ||
    migration_fail "cannot read the migration Job: read '$logs'"
  [[ " $types " != *' Complete '* ]] || break
  [[ " $types " != *' Failed '* ]] || migration_fail "the migration failed: read '$logs'"
  (($(now) < deadline)) ||
    migration_fail "the migration did not complete within 270 s: read '$logs' now," \
      "because Kubernetes soon deletes the pod and its log"
  sleep 5
done

kubectl apply -k "$overlay" || fail "cannot apply the Kustomization"

# One budget for all rollouts. kubectl reads a timeout of 0s as no limit, so none is left at 0.
deadline=$(($(now) + 300))
for app in "${apps[@]}"; do
  left=$((deadline - $(now)))
  ((left > 0)) || fail "no time left for the rollout of $app: the rollouts share 300 s"
  kubectl -n "$ns" rollout status "deploy/job-alerts-$app" --timeout="${left}s" ||
    fail "the rollout of $app did not finish"
done

deadline=$(($(now) + 60))
while left=$((deadline - $(now))) && ((left > 0)); do
  code=$(curl -sS --max-time $((left < 5 ? left : 5)) -o /dev/null -w '%{http_code}' "$health") || code=
  if [[ $code == 200 ]]; then
    echo "deploy: $head is live"
    exit 0
  fi
  (($(now) + 5 < deadline)) || break
  sleep 5
done
fail "$health did not answer 200 within 60 s"
