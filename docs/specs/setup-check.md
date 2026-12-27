---
status: implemented # draft | approved | implemented | superseded
phase: Foundations # Foundations | MVP | v1 | Mobile and polish | Later
packages: [harness]
---

# Check the human setup against GitHub

## Problem

`docs/setup.md` lists every step only a human can do, but nothing compares it with GitHub, so its State column goes stale. Secret scanning was recorded as on while it was off (2026-12-24), and later as off while it was on (2026-12-26). `auto-deploy` slice 3 merged before its setup rows were done: the `deploy` job then ran on `main` without waiting for approval, and stopped only because its secrets don't exist (runs of 2026-12-26). The template solved this with `pnpm setup:check` (ai-bootstrap #22). This ports it, following the plan's "Learning loop" and "Pull-request loop" rows (`job-notification-app-project-plan.md`, AI-led development harness).

## Scope

**In:**

- `pnpm setup:check [--repo owner/name]`: a read-only command that compares GitHub's settings with what this repo expects.
- `.github/rulesets/main.json`: the `main` ruleset as it is today, including its one bypass, so there is something to compare with. No such file exists here yet.
- `docs/setup.md`, `AGENTS.md` and the `retro` skill point at the command, and the ledger's stale rows are corrected.

**Out (and where it goes instead):**

- Changing any setting or secret: not planned. The command only reads. A human runs the ledger's commands.
- Changing the ruleset itself, for example its admin bypass: its own spec, if wanted. The file records it as it is.
- Machines, Tailscale, Cloudflare and the cluster: they stay rows in `docs/setup.md` that a human checks by hand.
- Running it in CI: a later spec, if wanted. `GITHUB_TOKEN` can't read these settings.
- The template's `is_template` check, its `--no-template` flag and its required `retro` label: not planned. This repo isn't a template, and `retro.yml` uses no label.

## Behaviour

**Changes from the template's version:** TypeScript in `packages/harness/src/`, with `gh` injected, like `template:sync`. A check the token may not see is a `skip`, not an error, because cloud threads can't read environments or secrets. New checks: auto-merge, CodeQL, workflows and the `production` environment. Pending live procedures come from the ledger, not the spec index.

**`pnpm setup:check`** makes `gh api` GET calls only, and asks for lists page by page. `--repo` defaults to `GITHUB_REPOSITORY`, then the `origin` remote. It prints one line per result, then `setup-check: <n> ok, <n> fail, <n> skip, <n> info`.

| Line                                 | Passes when                                                                                                                                                                                                                |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ruleset`                            | An active ruleset on the default branch has every rule in `.github/rulesets/main.json` with the same parameters, and no bypass actor that the file doesn't list. List order and extra parameters from GitHub don't matter. |
| `secret-scanning`, `push-protection` | Each is `enabled`.                                                                                                                                                                                                         |
| `auto-merge`                         | The repository allows auto-merge, which `pnpm pr:queue` needs.                                                                                                                                                             |
| `codeql`                             | CodeQL default setup is `configured`.                                                                                                                                                                                      |
| `labels`                             | `migration-reviewed`, `template-sync`, `conflict-autofix-failed` and `no-conflict-autofix` exist.                                                                                                                          |
| `workflows`                          | Every file in `.github/workflows/` is an `active` workflow on GitHub. GitHub turns off scheduled workflows in quiet public repositories.                                                                                   |
| `production`                         | The `production` environment exists, has at least one required reviewer, and limits which branches may deploy by name ("Selected branches and tags").                                                                      |
| `secrets`                            | `production` has every secret that `images.yml` reads, and the repository has every secret that the other workflows read, `GITHUB_TOKEN` aside. The names come from the workflow files. Only names are read, never values. |

- `ok <name>`: it matches. `fail <name>: <what differs>`: it doesn't.
- `skip <name>: <reason>`: the token may not see it, so nobody knows. This is for HTTP 403 or 404 on the `codeql`, `production` and `secrets` calls, and for a field GitHub leaves out (`bypass_actors`, `security_and_analysis`, `allow_auto_merge`).
- `info <name>: <detail>`: never fails. One `ruleset` line per rule on GitHub that the file doesn't have, and one `live-procedures` line per row under "Pending live procedures" in `docs/setup.md`.

| Exit | When                                                                                                                            |
| ---- | ------------------------------------------------------------------------------------------------------------------------------- |
| 0    | Nothing fails. `skip` lines may remain, and the summary counts them.                                                            |
| 1    | At least one `fail`.                                                                                                            |
| 2    | Bad arguments, no `gh`, or any other failed call: one `setup-check:` line on stderr that names the call, and nothing on stdout. |

A human gets every answer where `gh` is signed in. A cloud thread skips `production` and `secrets`.

## Acceptance criteria

Test file: `packages/harness/src/setup-check.test.ts`, with a fake `gh`. No network.

- **AC-1:** Given a ruleset that matches `.github/rulesets/main.json`, with extra parameters, lists in another order and one rule the file doesn't have, and secret scanning, push protection and auto-merge on, when `setup:check` runs, then it prints `ok` for those four checks, an `info ruleset:` line naming the extra rule, exits 0, and every `gh` call was a GET.
- **AC-2:** Given no active ruleset on the default branch, or one with a missing rule, a different parameter or a bypass actor the file doesn't list, or secret scanning, push protection or auto-merge off, when it runs, then each problem is named on its own check's `fail` line and it exits 1.
- **AC-3:** Given `gh` is missing, the repository or rulesets call fails, or an argument is wrong, when it runs, then stderr has exactly one `setup-check:` line naming the call or argument, stdout is empty and it exits 2.
- **AC-4:** Given GitHub leaves out `bypass_actors`, `security_and_analysis` or `allow_auto_merge`, when it runs, then the affected checks are `skip` lines with the reason, never `ok`, the summary counts them, and they don't change the exit code.
- **AC-5:** Given CodeQL default setup isn't `configured`, one of the four labels is missing, or a workflow file is disabled or unknown on GitHub, when it runs, then the `codeql`, `labels` or `workflows` line is `fail`, naming the state, label or file, and it exits 1.
- **AC-6:** Given `production` doesn't exist, has no required reviewer or lets every branch deploy, or a secret that a workflow reads is missing, when it runs, then the `production` or `secrets` line is `fail`, naming the problem or the secret, and it exits 1. With all of them in place both are `ok`. On HTTP 403 or 404 each is `skip`, as `codeql` is. On any other error it exits 2.
- **AC-7:** Given a ledger with two rows under "Pending live procedures", when it runs, then it prints one `info live-procedures:` line for each, naming the spec and the criterion, and the exit code doesn't change.
- **AC-8:** Given the docs, when the test reads them, then `AGENTS.md` Commands lists `pnpm setup:check`, `docs/setup.md` names it and has a row for each check and each secret, and the `retro` skill's Steps run it and record each `fail` as a finding.
- **AC-9:** Given slice 2 is merged, when Sam runs `pnpm setup:check` where `gh` is signed in, then neither `production` nor `secrets` is `skip`, and every `fail` line matches a "not done" row in `docs/setup.md`. Once those are done, it exits 0. Live procedure, after merge.

## Slices

| #   | ACs                          | What ships                                                                                                                                                 | Est. core lines |
| --- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| 1   | AC-1, AC-2, AC-3, AC-4       | Walking skeleton: `pnpm setup:check` compares the ruleset, secret scanning and auto-merge with GitHub, with every kind of result and exit code.            | 400             |
| 2   | AC-5, AC-6, AC-7, AC-8, AC-9 | The checks for CodeQL, labels, workflows, the `production` approval and secrets, the pending live procedures, and the ledger and retro step that use them. | 390             |

Slice 2 ships the remaining checks with the docs, because a `fail` line is only useful with the row that says how to fix it.

## Open questions

- [x] 1. The `main` ruleset lets organization admins bypass it, and `pr-loop` Decision 5 keeps that. Should the check accept it? Default: yes. The file lists that one bypass, and any other bypass is a `fail`.
- [x] 2. Should a missing required reviewer on `production` be a `fail`? Default: yes. `auto-deploy` relies on that click before each deploy.
- [x] 3. Should the command read the names of the secrets? It can't see values. Default: yes. Missing secrets are why every deploy job fails today.
- [x] 4. Should a check the token can't see make the run fail? Default: no. It prints `skip`, and the summary counts it.

Sam approved the spec with every default on 2026-12-26.

## Live procedure results

- **AC-9, 2026-12-26, first run: superseded by the correction below.** After slice 2 merged (#186), Sam ran `pnpm setup:check` locally, where `gh` is signed in. It printed `ok` for all nine checks, `production` and `secrets` included, and `setup-check: 9 ok, 0 fail, 0 skip, 16 info`, which means exit 0. With no `fail` line, the ledger's `production` and `KUBECONFIG` rows were out of date, and are corrected with this record.
- **Correction, 2026-12-26:** that `ok production` was wrong. The branch policies call of the row "`production` deployments limited to `main`" gave Sam HTTP 404, so the environment is set to "Protected branches only". GitHub's docs say that [every branch can then deploy](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments) if no branch has a branch protection rule. This repo protects `main` with a ruleset, and the docs don't say that one counts. The check now fails on that setting, as AC-6 asks. AC-9 runs again once `production` is limited to `main` by name.
- **AC-9, 2026-12-26, second run: passed.** Sam set `production` to "Selected branches and tags" with only `main`, seen on its settings page. After the fix merged (#209), Sam pulled `main` and ran `pnpm setup:check` where `gh` is signed in. It printed `ok` for all nine checks and `setup-check: 9 ok, 0 fail, 0 skip, 13 info`, which means exit 0.

## Dependencies

- `pr-loop` (the ruleset), `guardrails` (secret scanning, the `migration-reviewed` label), `agent-queue` (auto-merge), `auto-deploy` (the `production` environment and its secrets), `conflict-autofix` and `template-sync` (labels), `learning-loop` (the `retro` skill).
- Template: ai-bootstrap #22, issue #74. Portfolio's version of this spec is the closer model.
