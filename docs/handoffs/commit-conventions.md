---
spec: docs/specs/commit-conventions.md
---

# commit-conventions: handoff

## Plan

Reviewed 2026-12-27 by the main session. The template's version is ai-bootstrap #108 and #109: read `scripts/commit-subject.mjs` and `.github/workflows/pr-title.yml` there, and adapt.

**Slice 1**

1. `packages/harness/src/commit-subject.test.ts`: AC-1 to AC-5. Import the module inside a helper, so each test fails on its own. AC-4 is a temp SHA-256 git repo holding the module, the bin and a `package.json` with `"type": "module"`; its `core.hooksPath` has a wrapper that runs `sh -e <repo>/.husky/commit-msg "$@"`, as husky does. Don't rely on `.husky/_`, which is generated.
2. `packages/harness/src/commit-subject.ts`: `checkSubject(subject, kind)` returns `{ ok: true }` or `{ ok: false, reason }`; `commitSubject(args)` returns `{ stderr, code }`. Each reason names the broken part. Count characters with `[...subject].length`. Then the thin `src/bin/commit-subject.ts`, `.husky/commit-msg`, and the module's line in `.github/security-paths.txt`.
3. `open-pr` step 2 (72 characters, checked by `commit-msg`) and step 3 (100 characters, with the example).
4. `AGENTS.md`: the Conventions line. Make room by cutting words another line already says (lines 16, 77, 78, 105 and 106 joined, 137, 197).
5. `packages/harness/AGENTS.md`, the spec index and a ledger row for #108.

**Slice 2**

1. `packages/harness/src/pr-title-workflow.test.ts`: AC-6, modelled on the `review-verdicts` AC-8 tests.
2. `.github/workflows/pr-title.yml`, shaped like `review-verdicts.yml`: `checkout@v7` with `persist-credentials: false`, no install. Drafts and stacked PRs are checked too. No `merge_group` trigger, because the check isn't required.
3. `open-pr`, Fixing an open PR: a red `pr-title` is fixed by editing the title, also with `gh api -X PATCH repos/{owner}/{repo}/pulls/<n> -f title=…`.
4. `.claude/rules/pr.md` (a bullet, and the new files in `paths:`), `packages/harness/AGENTS.md`, a `docs/setup.md` row for AC-7, the spec index, and ledger rows for #109 and #110 (`skipped`: the check isn't required here).

**Risks:** git runs `pre-commit` (the whole `pnpm check`) before `commit-msg`, so check the message file with the script first.

## Slices

| #   | State     | Branch                         | PR  |
| --- | --------- | ------------------------------ | --- |
| 1   | merged    | `claude/project-thread-yikue7` | 215 |
| 2   | in review | `claude/project-thread-3wbslz` | 216 |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Every slice is built. Start line: `Record commit-conventions AC-7`, in a new session from latest `main`, once slice 2 is on `main`.

Read: the spec's Verification procedure (AC-7) and the `commit-conventions` row in `docs/setup.md`.

Then: run the procedure, record it under Results, set the spec and its index row to `implemented`, remove the `docs/setup.md` row, and set slice 2's row to `merged`.

Lessons:

- Two harness tests need the Node major in `.nvmrc`. Cloud containers have 22 and 24: `npm i node@26` outside the repo gives one to put first on `PATH`.
- A test that reads a skill's section splits on `## `, as `cross-pr-conflicts.test.ts` does. `section()` from `specs.ts` stops at a `#` comment in a code block.
