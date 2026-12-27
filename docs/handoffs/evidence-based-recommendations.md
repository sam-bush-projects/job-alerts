---
spec: docs/specs/evidence-based-recommendations.md
---

# evidence-based-recommendations: handoff

## Plan

Reviewed 2026-12-26 by the main session. All tests go in `packages/harness/src/evidence.test.ts`. The template's version is ai-bootstrap #115, #116 and #117 (one per slice): read its `packages/harness/test/evidence.test.ts` and `packages/harness/src/specs.ts`, and adapt.

**Slice 1**

1. `test-fixtures/evidence/good.md`, from the template's fixture: a `trend, judgment` row exactly 12 months old with a date inside its link, a `judgment` row, a `data` row with an escaped `\|`, and a `practice` row.
2. Tests for AC-1 to AC-4. Import the checker inside a helper, so each test fails on its own. The exempt example is `vertical-slices`. Also test an `evidence-date` followed by a `# comment`.
3. `specs.ts`: `LEGACY_NO_EVIDENCE` and `checkSpecEvidence()`, on the existing `section`, `table` and `readLimit`. Don't import `frontmatter.ts`: every module a `bin/` script reaches is on the sensitive list (`review-verdicts.test.ts`). Read `evidence-date` with a small regex inside the frontmatter; `YYYY-MM-DD` counts as missing.
4. The 11 exempt specs: `agent-commits`, `auto-deploy`, `kubernetes-deploy`, `network-policies`, `platform-feeds`, `pre-push-review`, `setup-check`, `unsupported-sites`, `vertical-slices`, `watch-dashboard`, `worker-egress`.
5. `docs/evidence.md`, `docs/specs/_template.md`, workflow step 2 of `docs/specs/README.md`, `packages/harness/AGENTS.md`, and a ledger row for #115.
6. Root `AGENTS.md`: a Limits row (`Trend source max age`, `packages/harness/src/specs.ts`, `12 months`) and a Conventions line. To make room:
   - Join the two "production credentials" lines (Guardrails, Boundaries) into the Boundaries one, keeping "the repo, a `.env` file or an agent's shell".
   - Join the "Merge only after" and "Should-fix findings" bullets in Pull requests.
   - Cut words the same line or section already says: "each session works in its own git worktree", "a PR ships one slice", "one slice per session" (Subagents), "Agents never add it", "reports its CI state without waiting", "Don't request the other maintainers".
   - Don't join the `Subagent turns` line to the one above it (`refactor-step` AC-1).

Fixed after the merge by template PR 128: a `None open.` line below plain text, such as the template's guide text, means no open questions.

**Slice 2**

1. Tests for AC-5 and AC-6. `write-spec` has a `## Checklist`, not Steps; the planner's rules are under Planning rules. `section()` stops at headings inside a fenced block, so read the output formats with a small helper.
2. Text only, with every step number kept: `write-spec` (Read first, steps 3, 10 and 13, Report), `implement-spec` step 3, `planner` (last planning rule and `### Questions`), `reviewer` (a ninth check, and `Basis:` at the end of findings 1 and 2). Leave `**Verdict:**` and the severity words alone: `review-record` reads them.
3. `packages/harness/AGENTS.md`, the spec index, and a ledger row for #116.

**Slice 3**

1. Tests for AC-7.
2. `docs/retros/_template.md`: `| Lesson | Measure | Value then | Value now |` under `## Data` and `| Lesson | Measure | This week |` under `## Changes`. No new or renamed heading (`learning-loop` AC-7).
3. `retro` skill: step 1 compares the previous retro's measures ("None" if it named none), step 3 finds a root cause for one that did not improve, step 4 fills the lesson table with the PR count. The collector has no totals line here. Keep step 7's wording (`agent-queue` AC-5).
4. Spec and index to `implemented`, and a ledger row for #117.

**Risks:** don't edit `subagents.md`, `skills.md` or `learning-loop.md`: a second spec makes `pnpm slice:size` exit 1. `AGENTS.md` stays nearly full after slice 1.

## Slices

| #   | State  | Branch                         | PR  |
| --- | ------ | ------------------------------ | --- |
| 1   | merged | `claude/project-thread-c21dse` | 202 |
| 2   | merged | `claude/project-thread-zzx85z` | 207 |
| 3   | merged | `claude/project-thread-344g7f` | 211 |

States: `not started`, `in progress`, `in review`, `merged`.

## Next session

Start line: none. Every slice is built, no live procedure is left, and the spec is `implemented`.

Lessons:

- Text-only slices skip the `refactorer`. In `evidence.test.ts`, `item()` reads one numbered step and `flat()` ignores wrapping.
- Two harness tests need the Node version in `.nvmrc`: with another major, `.claude/hooks/run.sh` refuses to run a hook.
- `AGENTS.md` is at about 17,990 of 18,000 bytes and 199 lines.
- Ledger rows: commit `pending` first, then set the final status and the port PR number in a second commit on the same branch.
- The next retro has nothing to compare: no retro up to W51 named a measure. It writes "None" and names the first ones.
