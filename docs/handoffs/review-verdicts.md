---
spec: docs/specs/review-verdicts.md
---

# review-verdicts: handoff

## Plan

Approved 2026-12-25 by Sam, with the spec. Answers: as in the spec's Decisions.

### Order

1. **Spec PR:** the spec, its index row and `docs/handoffs/review-verdicts.md` with this plan. Kept apart because spec and slice together would come close to the 600-line cap.
2. **Slice PR,** about 400 core lines, after the spec PR has merged. #144 (grill-me), which changes some of the same files, merged first.

### Slice PR: tests first

All in `packages/harness/src/review-verdicts.test.ts` (new).

| AC   | Proof                                                                                                                                                                   |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-1 | Temp git repo, script run as a child process: listed path, rename out of one, other files, Markdown and tests                                                           |
| AC-2 | Temp git repo: a removed pattern still counts, also with a later `--base`; missing list, comments only, unknown base exit 2                                             |
| AC-3 | The repo's own list against the spec's sample paths; literal paths exist; every module the `bin/` scripts import is on the list (except `slice-size.ts` and `specs.ts`) |
| AC-4 | Reads `open-pr`, the PR template, `reviewer` and `AGENTS.md`                                                                                                            |
| AC-5 | Live, after merge                                                                                                                                                       |

### Then the change

1. `.github/security-paths.txt`: the seven groups in the spec.
2. `packages/harness/src/security-paths.ts`: reads the list and matches paths. Its own file, because the template's slice 2 reuses it. Not Node's `matchesGlob`, which skips names that start with a dot under `**`.
3. `packages/harness/src/review-verdicts.ts` and `src/bin/review-verdicts.ts`, with `review:verdicts` in `package.json`.
4. `open-pr`: step 2, "Fixing an open PR", Stop and Report. The own-limits list in step 6 stays as it is: a test ties it to `docs/specs/agent-queue.md`, a second spec. Record the reviewed commit: leave out `--base` when it is unknown, and keep the earlier verdict when a later run says "not needed". No step is renumbered.
5. `reviewer.md`: the rate-limit check, added last so no item is renumbered. PR template: the `Security review:` line.
6. `AGENTS.md`: the command goes into the existing `open-pr` line under Skills. After #144 the file has 199 lines and the limit is under 200, so no line can be added.
7. `.claude/rules/pr.md`, `packages/harness/AGENTS.md`, the AC-5 row in `docs/setup.md`, the spec index and the #91 row in `docs/template-sync.md`.

Left out: the template's `README.md` copy steps and `add-package` edit. This repo has neither.

### Risks

- The security review adds a review to about 17 in 40 PRs, which uses Sam's plan.
- The tests prove what the skill says, not that an agent follows it. AC-5 covers that.
- The slice changes `.claude/`, `.github/` and `packages/harness/`, so the agent can't queue its PR unless Sam asked for it in the thread that opens it (`open-pr` step 6).

## Plan: slice 2

Reviewed by the building agent (Sam approves specs only, 2026-12-25). Sam approved the spec change the same day.

Tests first, in `packages/harness/src/review-verdicts.test.ts`: AC-6 and AC-7 run the script in a temp git repo with `PR_BODY` set, AC-8 reads the workflow, the PR template and `open-pr`, AC-9 matches sample paths. AC-10 is live, after merge.

1. `packages/harness/src/pr-verdicts.ts` (new, pure): body, changed files and sensitive paths in, problems out. It drops HTML comments and code blocks, reads only the Commands run section, and never quotes the description. A fixed word ends at the end of the line or at `,`, `.` or `;`. A line counts as naming a review if it holds the name once Markdown marks are removed, in any case. Start from the template's `scripts/pr-verdicts.mjs` as #96 leaves it.
2. `packages/harness/src/review-verdicts.ts`: `--check`. Exit 0, 1 or 2 as in the spec. `src/bin/review-verdicts.ts` passes `PR_BODY`.
3. `packages/harness/src/security-paths.ts`: exempt only test source files. `.github/security-paths.txt`: the package files and `pr-verdicts.ts` (AC-3 fails without the second).
4. `.github/workflows/review-verdicts.yml` (new): the five events, `branches: [main]`, 5-minute timeout, `contents: read`, checkout with `fetch-depth: 0` and `persist-credentials: false`, no install step.
5. PR template and `open-pr`: both review lines, the red-check fix (edit the description), and the wait after "ready". No step is renumbered. Leave the own-limits line in step 6, `docs/specs/agent-queue.md` and `pr-queue-rules.test.ts` alone: another thread changes them and merges first.
6. `.claude/rules/pr.md`, `packages/harness/AGENTS.md`, the AC-10 row in `docs/setup.md`, the spec index and the #94 row in `docs/template-sync.md`. `AGENTS.md` can't grow by a line.

## Plan: slice 3

Reviewed by the building agent (Sam approves specs only, 2026-12-25). Tests first: AC-11 and AC-12 in `packages/harness/src/review-verdicts.test.ts`, AC-14 in `packages/harness/src/pr-queue.test.ts`. AC-13 is live, after merge, and an agent can run all of it.

1. `.github/workflows/pr-review.yml`: an `id` on the Claude step, `--json-schema` in `claude_args`, the verdict rules under CI context, and a last step after "Require the review comment" that reads the verdict from `env` with inline `node -e`. Start from the template's `ai-review.yml` (#96). Keep `--allowedTools` and the turn limit: other tests pin them.
2. `packages/harness/src/pr-queue.ts`: for `review` and `review-verdicts` from GitHub Actions (app 15368), drop skipped runs before the newest one is picked, and want a `success`. An unfinished or red run gives one line, not two. Skip the missing-run rule when `user.login` is `dependabot[bot]`. The fixtures of a ready PR in the existing tests need both runs.
3. `open-pr` steps 5 and 6, "Fixing an open PR" (it says that old, skipped runs count as passed) and `.claude/rules/pr.md`. No step is renumbered.
4. The AC-13 row in `docs/setup.md`, the spec index. The #96 row in `docs/template-sync.md` goes in the AC-13 PR, which knows this PR's number. `AGENTS.md` can't grow by a line.

`pr-review.yml` and `pr-queue.ts` are on the sensitive list, so /security-review runs before the push.

## Slices

| #   | State  | Branch                         | PR   |
| --- | ------ | ------------------------------ | ---- |
| 1   | merged | `claude/project-thread-7fcicn` | #149 |
| 2   | merged | `claude/project-thread-pvh916` | #153 |
| 3   | merged | `claude/project-thread-tuh3ex` | #165 |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: None. Every slice is merged, and AC-5, AC-10 and AC-13 are recorded in the spec.

Parser fix, 2026-12-26 (ai-bootstrap #118, after #179): a comment that opens on a bullet or in a quote hides the lines after it, a struck-through second line counts, NAME and FINDING are placeholders only where the template puts them, and `<` never starts a name, finding or reason.

Parser fix, 2026-12-27 (ai-bootstrap #130, which includes #120): `packages/harness/src/pr-verdicts.ts` now has the template's parser, in TypeScript. One difference, after CodeQL alerts on this PR: inside a block of HTML, `--!>` ends a comment too, as in HTML (the template has this since #133). It follows quotes, list items, HTML blocks and tags as GitHub does, which closes the two gaps that the 2026-12-26 fix left. Known gaps, in the template too, each needing unusual input:

- A tag left open across a blank line, then a fence or heading, can hide a second line.
- After a quoted value that stays open (`<div title="`, a blank line), a second line counts although GitHub may hide it. This is on purpose: hiding it could miss a real one.
- An underlined heading does not end the Commands run section.
- A second line whose name holds a tag with a `>` in a quoted value, a link, an HTML entity or a `<1>` that is no tag does not count.
- A `<!--` inside inline code or HTML that spans lines can hide a second line.
- A backtick inside inline `<? ??>` or `<![CDATA[ ]]]>` (an extra `?` or `]` before the end), or after `--->` in a comment that really ends later, can hide a second line.
- After a comment that ends at `--!>`, a second comment on the line counts as text up to the next `-->`. This can only make the check fail, not pass.
- One 64,000-character line of unclosed `<?` or `<!X ` takes about a second to read.

Parser fix, 2026-12-27 (ai-bootstrap #133): the parser matches the template's again, in TypeScript. `--!>` ends a comment in ordinary text too. Verdict lines no longer pass after a comment that outlives its HTML block, quote or list item, or after a quoted value left open in a tag; they can still contradict one. A name counts with `<?x?>`, `<!X>` or CDATA inside it. An escaped `<!--`, or one in a tag's title, hides nothing.

Parser fix, 2026-12-27 (ai-bootstrap #135): only a tag that Markdown accepts counts as one, so a backtick in text that only looks like a tag can open inline code. A backtick inside a comment, a link in `<>` or an escape opens none. A `<!--` inside inline `<? ?>`, `<!X >` or CDATA hides nothing, and a comment that ends in `--->` counts as text. The known gaps above are current.

Lessons:

- A skill may name only paths that exist in backticks: write /security-review and origin/HEAD without backticks in `open-pr` (`skills` AC-3).
- `cross-pr-conflicts` AC-3 takes the first "Exit 2" in `open-pr` step 2 as the `pr:conflicts` one, so the security check says "Exit code 2".
- `AGENTS.md` must stay under 200 lines and 18,000 bytes.
