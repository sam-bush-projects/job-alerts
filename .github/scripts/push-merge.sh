#!/usr/bin/env bash
# Checks the merge that Claude resolved, has GitHub create it as a signed commit
# and moves the PR branch to it. Spec: docs/specs/conflict-autofix.md.
# Env: BRANCH, GITHUB_REPOSITORY, GH_TOKEN. Exit 0, or 1 with one `push-merge:` line. The
# reason also goes to "$0.reason" for the workflow, after `GitHub: ` if GitHub refused.
set -euo pipefail

# Only our own lines reach stderr, so a failure is always exactly one.
exec 3>&2 2>/dev/null
reason="$(realpath "$0").reason" tmp="" ref="" uploaded="" finished=""

refuse() {
  finished=1
  printf '%s\n' "${2:-}$1" >"$reason" || true
  printf 'push-merge: %s\n' "$1" >&3
  exit 1
}
short() { printf '%s' "$1" | tr -s '\r\n' ' ' | tail -c 200; }
push() { git -c core.hooksPath=/dev/null push -q --no-verify origin "$1"; }
cleanup() {
  trap - EXIT
  if [ -n "$ref" ] && ! push ":$ref" >/dev/null 2>&1 && [ -n "$uploaded" ]; then
    echo "push-merge: could not delete $ref" | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}" || true
  fi
  [ -z "$tmp" ] || rm -rf "$tmp"
  [ -n "$finished" ] || refuse "unexpected failure"
}
trap cleanup EXIT
trap 'exit 1' INT TERM

[ -n "${BRANCH:-}" ] && [ -n "${GITHUB_REPOSITORY:-}" ] || refuse "BRANCH or GITHUB_REPOSITORY is not set"
# git prints some paths relative to the current directory and others to the root.
cd "$(git rev-parse --show-toplevel)" || refuse "not in a git checkout"
tmp=$(mktemp -d)
head=$(git rev-parse --verify HEAD) || refuse "no HEAD commit"
base=$(git rev-parse --verify MERGE_HEAD) || refuse "no merge in progress"

git diff --name-only --diff-filter=U --no-ext-diff -z >"$tmp/unmerged" || refuse "git diff failed"
mapfile -d '' unmerged <"$tmp/unmerged"
[ "${#unmerged[@]}" -eq 0 ] || refuse "$(printf '%q' "${unmerged[0]}") is still unmerged"

# Redo the merge: only the files that conflicted may differ from it.
status=0
git merge-tree --write-tree --no-messages -z "$head" "$base" >"$tmp/merge" || status=$?
[ "$status" -le 1 ] || refuse "git merge-tree failed"
mapfile -d '' merged <"$tmp/merge"
declare -A conflicted=()
# Each entry is "<mode> <object> <stage>\t<file>". Stage 2 is the PR's side, 3 is main's.
for entry in "${merged[@]:1}"; do
  file=${entry#*$'\t'} info=${entry%%$'\t'*}
  conflicted[$file]+=" ${info##* }"
done
tree=$(git write-tree) || refuse "git write-tree failed"
git diff-tree -r --name-only --no-renames -z "${merged[0]}" "$tree" >"$tmp/changed" || refuse "git diff-tree failed"
mapfile -d '' changed <"$tmp/changed"
for file in "${changed[@]}"; do
  [ -n "${conflicted[$file]:-}" ] || refuse "$(printf '%q' "$file") changed but had no conflict"
done

# A workflow changed on both sides needs a human. This finds the ones git merged cleanly:
# they match neither side. The loop below refuses the ones that conflicted.
git diff-tree -r --name-only --no-renames -z "$head" "$tree" -- .github/workflows >"$tmp/workflows" || refuse "git diff-tree failed"
mapfile -d '' workflows <"$tmp/workflows"
for file in "${workflows[@]}"; do
  git --literal-pathspecs diff-tree -r --quiet "$base" "$tree" -- "$file" ||
    refuse "$(printf '%q' "$file") is a workflow changed on both sides, which needs a human"
done

# What each side renamed to each path. If the other side adds a file there, or renames another one
# to it, git reports the conflict like two adds.
git merge-base --all "$head" "$base" >"$tmp/bases" || refuse "git merge-base failed"
mapfile -t ancestors <"$tmp/bases"
declare -A sources=()
for side in "$head" "$base"; do
  for ancestor in "${ancestors[@]}"; do
    git diff-tree -r -M --diff-filter=R --name-status -z "$ancestor" "$side" >"$tmp/renames" || refuse "git diff-tree failed"
    # Each entry is "R<similarity>", the old path, the new path.
    while IFS= read -r -d '' _ && IFS= read -r -d '' from && IFS= read -r -d '' to; do
      sources[$side:$to]+="$from//"
    done <"$tmp/renames"
  done
done

empty=$(git hash-object -t tree /dev/null) || refuse "git hash-object failed"
marker='^(<{7}|={7}|>{7}|\|{7})( |'$'\r''?$)'
for file in "${!conflicted[@]}"; do
  name=$(printf '%q' "$file")
  # Two branches' migrations can't be combined by editing text.
  [[ $file != packages/db/migrations/* ]] || refuse "$name is under packages/db/migrations, which needs a human"
  # Even when the resolution is one side's version: that drops the other side's change.
  [[ $file != .github/workflows/* ]] || refuse "$name is a workflow changed on both sides, which needs a human"
  [ "${file##*/}" != pnpm-lock.yaml ] || refuse "$name conflicted, which needs a human"
  # Claude can't stage a deletion, so its only resolution would bring the file back.
  [[ ${conflicted[$file]} == *" 2 3" ]] || refuse "$name was deleted or renamed on one side, which needs a human"
  # A rename against an edit has all the stages, at a path only one side has.
  for side in "$head" "$base"; do
    git cat-file -e "$side:$file" || refuse "$name was deleted or renamed on one side, which needs a human"
  done
  [ "${sources[$head:$file]:-}" = "${sources[$base:$file]:-}" ] ||
    refuse "$name was deleted or renamed on one side, which needs a human"
  # A binary file has no markers, so staging it would drop one side unnoticed.
  for side in "$head" "$base" "$tree"; do
    stat=$(git --literal-pathspecs diff-tree -r --numstat --no-renames "$empty" "$side" -- "$file") ||
      refuse "git diff-tree failed for $name"
    [[ $stat != -$'\t'* ]] || refuse "$name is a binary file, which needs a human"
  done
  if git cat-file -e "$tree:$file"; then
    git cat-file blob "$tree:$file" >"$tmp/blob" || refuse "cannot read $name"
    status=0
    grep -aqE "$marker" "$tmp/blob" || status=$?
    [ "$status" -ne 0 ] || refuse "conflict marker left in $name"
    [ "$status" -eq 1 ] || refuse "cannot search $name"
  fi
  git --literal-pathspecs diff --quiet --no-ext-diff --no-textconv -- "$file" || refuse "$name has unstaged edits"
done

# GitHub's API needs the tree and parents uploaded. A ref outside refs/heads starts no workflow.
message="Merge branch 'main' into $BRANCH"
local_sha=$(git -c user.name=conflict-autofix -c user.email=conflict-autofix@users.noreply.github.com \
  commit-tree --no-gpg-sign "$tree" -p "$head" -p "$base" -m "$message") || refuse "git commit-tree failed"
ref="refs/conflict-autofix/$local_sha"
out=$(push "$local_sha:$ref" 2>&1) || refuse "could not upload the merge: $(short "$out")" "GitHub: "
uploaded=1

# No author or committer: GitHub signs only when they are left out.
jq -n --arg message "$message" --arg tree "$tree" --arg head "$head" --arg base "$base" \
  '{message: $message, tree: $tree, parents: [$head, $base]}' |
  gh api -X POST "repos/$GITHUB_REPOSITORY/git/commits" --input - >"$tmp/commit" 2>"$tmp/err" ||
  refuse "GitHub did not create the commit: $(short "$(<"$tmp/err")")" "GitHub: "
sha=$(jq -er 'select(.verification.verified == true) | .sha' "$tmp/commit") ||
  refuse "GitHub did not sign the commit (not verified)" "GitHub: "
jq -n --arg sha "$sha" '{sha: $sha, force: false}' |
  gh api -X PATCH "repos/$GITHUB_REPOSITORY/git/refs/heads/$BRANCH" --input - >/dev/null 2>"$tmp/err" ||
  refuse "could not move the branch: $(short "$(<"$tmp/err")")" "GitHub: "

finished=1
echo "push-merge: pushed the signed merge $sha to $BRANCH"
