---
spec: docs/specs/setup-check.md
---

# setup-check: handoff

## Plan

Reviewed 2026-12-26 by the main session. Every automated test goes in `packages/harness/src/setup-check.test.ts`, with a fake `gh` that accepts only `['api', <path>]`. AC-9 is a live procedure.

**Slice 1**

1. Tests for AC-1 to AC-4, and `test-fixtures/setup-check/ruleset.json`: the live answer for ruleset 28761361, so AC-1 compares `main.json` with GitHub, not with itself. Import the module inside the helper, so each test fails on its own.
2. `.github/rulesets/main.json` (the 8 rules, the `OrganizationAdmin` bypass; no ids or dates), `src/setup-check.ts`, `src/bin/setup-check.ts`, the `package.json` script and a line in `.github/security-paths.txt`. Reuse `resolveRepo`, `SyncDeps` and `SyncResult` from `template-sync.ts`. Don't export its `fetchPages`: it doesn't name the failed call. Build stdout only once every call has answered.
3. A missing rule stays `fail` when `bypass_actors` is hidden. Only an otherwise clean ruleset becomes `skip`.
4. Docs: `docs/setup.md` (secret scanning and ruleset rows, a sentence naming the command), `packages/harness/AGENTS.md`, a `pending` row for ai-bootstrap #22, and root `AGENTS.md`. That file is at both caps (18,000 bytes, under 200 lines): merge the `pnpm test` and `pnpm test:int` lines and shorten the `refactor:check`, `template:sync` and `pnpm check` comments.

**Slice 2**

1. Tests for AC-5 to AC-8 in a temp project. The slice 1 cases need default answers for the new calls.
2. `src/setup-check.ts`: `get` and `list` gain a skip on HTTP 403 or 404, and `list` a key for object answers. Labels, workflows, CodeQL, `production`, secrets. Pending rows come from `table(section(…))` in `specs.ts`.
3. `production`: read the list `repos/<repo>/environments`. A list without it is `fail`; 403 or 404 on the list is `skip`.
4. `secrets`: one known to be missing is `fail`, even if the other call is denied. Otherwise a denied call makes it `skip`. If `production` doesn't exist, its secrets count as missing; test that this is `fail`, not `skip`.
5. Docs: `docs/setup.md` (rows for workflows, the `production` reviewer and each secret; the three stale "Before auto-deploy slice 3 merges" rows; AC-9 under Pending live procedures), the `retro` skill's step 1, the spec index, and the #22 row to `adapted`. The PR has `Closes #74`.

6. From slice 1's reviews: a table row under AC-2 for an extra required check on GitHub, a tag ruleset that must not count, `--repo a/b --x` naming `--x`, and an unreadable `.github/rulesets/main.json` named in the error.
7. ai-bootstrap #105 (auto-merge check, merged 2026-12-26): slice 1's `auto-merge` line and the ledger row cover it, and the `main` ruleset file requires `merge_queue`. Only its #105 row in `docs/template-sync.md` is new.
8. Since #180 (Tailscale by OIDC), `images.yml` reads one secret besides `GITHUB_TOKEN`: `KUBECONFIG`. The other workflows read `CLAUDE_CODE_OAUTH_TOKEN`.

**Risks:** a cloud thread gets 403 for environments and secrets, so only AC-9 proves those answers. A workflow file that isn't on `main` yet reads as unknown on GitHub.

## Slices

| #   | State     | Branch                         | PR  |
| --- | --------- | ------------------------------ | --- |
| 1   | merged    | `claude/project-thread-t601ta` | 181 |
| 2   | in review | `claude/project-thread-k3fpxl` |     |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Every slice is built. What is left is AC-9, a live procedure: once slice 2's PR has merged, Sam runs `pnpm setup:check` where `gh` is signed in. Record the date and result in the spec, remove its row in `docs/setup.md` and set the spec to `implemented`.

Read: the spec and `docs/setup.md` (Repository settings).

Lessons:

- The spec and this plan went in first, as #177: with them, slice 1 passed the 600-line cap. Slice 2's tests are about 345 lines of its 570.
- `.github/rulesets/main.json` is the expected value and `test-fixtures/setup-check/ruleset.json` is GitHub's answer. Never copy one from the other.
- `list()` in `setup-check.ts`, `list()` in `pr-queue.ts` and `fetchPages()` in `template-sync.ts` page through GitHub in nearly the same way. One shared helper is a possible later cleanup.
- In a second git worktree, two harness tests fail because `.git` is a file there. Use a clone.
