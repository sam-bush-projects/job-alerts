#!/usr/bin/env bash
# Writes needed=true or needed=false to GITHUB_OUTPUT: must HEAD be deployed? (docs/specs/auto-deploy.md)
# When in doubt it says true, and it always exits 0.
set -uo pipefail

answer() {
  echo "needed=$1" >>"$GITHUB_OUTPUT"
  echo "$2"
  exit 0
}

cd "$(dirname "${BASH_SOURCE[0]}")/../.." || answer true "deploying: cannot find the repository"

api=repos/${GITHUB_REPOSITORY-}/deployments
newest=$(gh api "$api?environment=production&per_page=100" |
  jq -r 'if type != "array" then error("not a list") else max_by([.created_at, .id]) | "\(.id) \(.sha)" end') ||
  answer true "deploying: cannot read the deployments"
read -r id sha <<<"$newest"
[[ $id =~ ^[0-9]+$ ]] || answer true "deploying: there is no deployment yet"
# GitHub lists the newest status first.
state=$(gh api "$api/$id/statuses?per_page=100" | jq -r '.[0].state') ||
  answer true "deploying: cannot read the status of deployment $id"
[[ $state == success ]] || answer true "deploying: the newest deployment, of $sha, has not succeeded"
git cat-file -e "$sha^{commit}" 2>/dev/null || answer true "deploying: the deployed commit $sha is unknown"

# What reaches an image or a manifest.
paths=(.github/workflows/images.yml Dockerfile .dockerignore package.json pnpm-lock.yaml
  pnpm-workspace.yaml tsconfig.base.json patches apps/api apps/web apps/worker packages/db
  packages/shared deploy/k8s ':(exclude,glob)**/*.md' ':(exclude,glob)**/*.test.ts'
  ':(exclude,glob)**/*.test.tsx' ':(exclude)deploy/k8s/data' ':(exclude)deploy/k8s/deployer.yaml')
# Each commit, not the two ends, so that a change and its revert both count.
commits=$(git log --full-history --format=%h "$sha..HEAD" -- "${paths[@]}") ||
  answer true "deploying: cannot compare with $sha"
[[ -n $commits ]] || answer false "nothing to deploy: no commit since $sha reaches an image or a manifest"
answer true "deploying: since $sha, these commits reach an image or a manifest: ${commits//$'\n'/ }"
