# Template sync

Which pull requests merged into the template have been ported here (spec: `docs/specs/template-sync.md`). `pnpm template:sync` lists the ones with no row, and a daily workflow opens a `template-sync` issue for each.

Upstream: sam-bush-projects/ai-bootstrap
Since: 2026-12-13

| Template PR | Status  | Port | Notes                                                                             |
| ----------- | ------- | ---- | --------------------------------------------------------------------------------- |
| #19         | adapted | #105 | Left out: the bootstrap prompt, README and the `setup-check` draft spec.          |
| #20         | skipped |      | Template-only record: the pr-loop AC-9 result.                                    |
| #21         | adapted | #92  | Left out: the bootstrap prompt, and the parts this repo already had.              |
| #22         | adapted | #181 | `setup-check` slice 1; slice 2 follows it.                                        |
| #23         | skipped |      | Template-only record: the setup-check AC-7 result.                                |
| #24         | adapted | #54  |                                                                                   |
| #25         | skipped |      | Template-only record: the guardrails, hooks and MCP live results.                 |
| #26         | skipped |      | Template decisions; its token-file exception would loosen the rule here.          |
| #27         | adapted | #55  |                                                                                   |
| #28         | adapted | #52  |                                                                                   |
| #29         | adapted | #53  |                                                                                   |
| #30         | adapted | #56  |                                                                                   |
| #31         | adapted | #61  |                                                                                   |
| #32         | adapted | #95  | Says who runs `pnpm install`; `open-pr` fetches `main` first.                     |
| #34         | adapted | #61  |                                                                                   |
| #35         | skipped |      | Template-only record: the vertical-slices AC-12 result.                           |
| #36         | skipped |      | Template-only record: the pre-push-review AC-10 result.                           |
| #37         | skipped |      | Template-only docs: fixes to its learning-loop and example specs.                 |
| #38         | adapted | #49  |                                                                                   |
| #39         | skipped |      | Template-only record: the agent-commits AC-5 result.                              |
| #40         | skipped |      | Template-only: the agent-setup spec for bootstrapping new repos.                  |
| #41         | skipped |      | Spec only (`merge-main-before-push`): ported with its first code slice.           |
| #42         | adapted | #110 | `merge-main-before-push` slice 1; stacked slices get `main` through their parent. |
| #43         | adapted | #56  |                                                                                   |
| #44         | skipped |      | Template-only: `bootstrap.md` for bootstrapping new repos.                        |
| #45         | skipped |      | Template-only record: the agent-setup live results.                               |
| #46         | adapted | #62  |                                                                                   |
| #47         | skipped |      | Spec only (`cross-pr-conflicts`): ported with its first code slice.               |
| #48         | adapted | #67  | `template-sync` slice 1.                                                          |
| #49         | adapted | #121 | `cross-pr-conflicts` slice 1: TypeScript here; a repeated ref counts once.        |
| #50         | skipped |      | Spec only (`conflict-autofix`): ported with its first code slice.                 |
| #52         | adapted | #107 | `session-per-slice` slice 1.                                                      |
| #53         | adapted | #62  |                                                                                   |
| #54         | adapted | #122 | `cross-pr-conflicts` slice 2: the CI check; queued runs are not cancelled.        |
| #55         | adapted | #108 | `session-per-slice` slice 2.                                                      |
| #56         | adapted | #69  | `template-sync` slice 2.                                                          |
| #57         | skipped |      | Spec only (`context-budget`): ported with its first code slice.                   |
| #58         | skipped |      | Spec only (`conflict-autofix`): ported with its first code slice.                 |
| #59         | skipped |      | Template-only docs: the bootstrap prompt.                                         |
| #60         | skipped |      | Spec only (`commit-conventions`): ported with its first code slice.               |
| #61         | adapted | #117 | `context-budget` slice 1.                                                         |
| #62         | skipped |      | Spec only (`usage-handoff`): ported with its first code slice.                    |
| #63         | skipped |      | Spec only (`evidence-based-recommendations`): ported with its first code slice.   |
| #65         | skipped |      | This repo already has a merge queue.                                              |
| #66         | adapted | #90  | `template-sync` slice 3.                                                          |
| #67         | skipped |      | `cross-pr-conflicts` slice 1 already puts the merge helper in its own file.       |
| #68         | skipped |      | This repo already has a merge queue.                                              |
| #69         | adapted | #154 | `conflict-autofix` slices 1 to 3.                                                 |
| #70         | skipped |      | Its settings were removed again in #74; its hand-off rule ships with #52.         |
| #71         | skipped |      | Spec only (`model-selection`): ported with its first code slice.                  |
| #72         | skipped |      | Spec only (`agent-queue`): ported with its first code slice.                      |
| #73         | adapted | #96  | `model-selection` slice 1. No `subagents` or `pr-loop` notes needed.              |
| #74         | adapted | #119 | `context-budget` slice 2.                                                         |
| #75         | adapted | #94  | `agent-queue` slice 1.                                                            |
| #76         | skipped |      | Template-only: a scratch file for the `conflict-autofix` live test.               |
| #79         | skipped |      | Template-only: a scratch file for the `conflict-autofix` live test.               |
| #80         | adapted | #99  | `agent-queue` slice 2.                                                            |
| #81         | skipped |      | Template-only: removes a `conflict-autofix` scratch file.                         |
| #82         | adapted | #118 | `agent-queue` slice 4. Also closes the flag-before-name gap.                      |
| #83         | skipped |      | Template-only record: the `conflict-autofix` live test.                           |
| #84         | adapted | #130 | `conflict-autofix` slice 4: the spec index order.                                 |
| #85         | adapted | #154 | `conflict-autofix`: missing tests and spec text.                                  |
| #86         | adapted | #127 | `context-budget` slice 3.                                                         |
| #87         | skipped |      | Not needed: the settings here have no `Write(path)` rules.                        |
| #88         | skipped |      | Not needed: `guard-merge` already denies these forms (checked 2026-12-24).        |
| #89         | skipped |      | Template-only record: the `context-budget` live check.                            |
| #90         | adapted | #144 | Here it reads the plan, asks if outside it and says the brief is uncommitted.     |
| #91         | adapted | #149 | `review-verdicts` slice 1. TypeScript here, and this repo's own path list.        |
| #93         | adapted | #156 | `refactor-step` slice 1. 40 turns here; migrations, stored data and emails too.   |
| #94         | adapted | #153 | `review-verdicts` slice 2. `pr:queue` unchanged; stacked PRs wait.                |
| #95         | adapted | #163 | `refactor-step` slice 2; slice 3 (`--undo`) is in the PR after it.                |
| #96         | adapted | #165 | `review-verdicts` slice 3. Runs on every PR; rules in the prompt; `pr:queue` too. |
| #98         | skipped |      | Template-only record: the `review-verdicts` AC-13 result.                         |
| #99         | adapted | #164 | `approval-rules` slice 1. The own-limits stop stays; queueing was already here.   |
| #100        | adapted | #156 | The `refactorer` here already read uncommitted work from the merge base.          |
| #101        | adapted | #175 | `review-assignment` slice 2. No last item, so nothing is ticked when queueing.    |
| #102        | adapted | #179 | `review-verdicts` slice 2: what #153 left open. Quotes and tabs too.              |
| #103        | skipped |      | `review-verdicts` slice 3 (#165) already has it, for `review` too.                |
| #104        | adapted | #187 | The script-first rule, with no red-run exception. #182 has the other two rules.   |
| #105        | skipped |      | Not needed: `setup-check` slice 1 (#181) checks it, and the setup row exists.     |
| #106        | skipped |      | Not needed: merges, cancelled runs and `\` were handled; no other bot commits.    |
| #107        | skipped |      | Template-only record: the `retro-collect-accuracy` AC-5 result.                   |
| #108        | adapted | #215 | `commit-conventions` slice 1. TypeScript, a husky hook, no retro change here.     |
| #109        | adapted | #216 | `commit-conventions` slice 2. Not required, no `merge_group`, skips Dependabot.   |
| #110        | skipped |      | Not needed: the `pr-title` check isn't required here.                             |
| #111        | adapted | #232 | `usage-handoff` slice 1, with #114. TypeScript hooks.                             |
| #112        | adapted | #233 | `usage-handoff` slice 2.                                                          |
| #113        | adapted | #239 | `usage-handoff` slice 3. TypeScript, in `packages/harness`.                       |
| #114        | adapted | #232 | `usage-handoff` slice 1: `run.sh` exits 0 for the two usage scripts.              |
| #115        | adapted | #202 | `evidence-based-recommendations` slice 1. The 11 exempt specs are this repo's.    |
| #116        | adapted | #207 | `evidence-based-recommendations` slice 2. `Basis:` ends each numbered finding.    |
| #117        | adapted | #211 | `evidence-based-recommendations` slice 3. No column totals here: add them up.     |
| #118        | adapted | #200 | `review-verdicts` slice 2: comments on bullets and in quotes, placeholders.       |
| #119        | adapted | #243 | Docs only: finished handoffs deleted, here in #243 and #244.                      |
| #120        | adapted | #222 | Ported with #130, which replaces the whole parser.                                |
| #121        | adapted | #245 | `usage-handoff` slice 4.                                                          |
| #123        | skipped |      | Template-only record: the commit-conventions AC-7 result.                         |
| #124        | adapted | #246 | `usage-handoff` slice 5; slice 4 (#245) ported the check on finished handoffs.    |
| #125        | skipped |      | Template-only record: the usage-handoff AC-6 result.                              |
| #126        | adapted | #214 | Step 6 here, noted in `agent-queue`, which holds the queueing rules.              |
| #127        | adapted | #219 | Set once in the root config, so new packages get it too; integration tests don't. |
| #128        | adapted | #221 | Slice 1 fix of `evidence-based-recommendations`. Here any `?` fails.              |
| #129        | skipped |      | Not needed: this repo is already on Node 26.                                      |
| #130        | adapted | #222 | Follow-up to #120. TypeScript; `--!>` also ends a comment in HTML (CodeQL).       |
| #131        | skipped |      | Template-only: `harness-eval` measures the template, and its spec says so.        |
| #132        | skipped |      | Template-only: `harness-eval` slice 1, and its spec says it isn't ported.         |
| #133        | adapted | #223 | Fix to `review-verdicts` slice 2. TypeScript; #222 already had part of it.        |
| #134        | skipped |      | Template-only: `harness-eval` slice 2, and its spec says it isn't ported.         |
| #135        | adapted | #224 | Fix to `review-verdicts` slice 2. TypeScript, same logic as the template's.       |
| #136        | skipped |      | Template-only: `harness-eval` slice 2, part 2, and its spec says it isn't ported. |
| #138        | adapted | #247 | Retro 2026-W52. Not its spec, prompt, `README`, `add-package` or stacked draft.   |
| #140        | adapted | #249 | `retro-collect-accuracy` AC-5. Only the dates: `--until` was already here.        |
| #141        | skipped |      | Not needed: rounds here are CI review comments, not read from a description.      |
| #144        | adapted | #266 | Lockfile only. Came from 11.0.10, so it also clears two low alerts.               |
| #145        | skipped |      | Template-only record: the retro-collect-week AC-5 result.                         |
| #146        | skipped |      | Not needed, as #141: the collector here never reads the in-session rounds.        |
| #147        | adapted | #254 | The newline rule only: the Node 26 setup command here already has `--no-use`.     |
| #148        | adapted | #255 | `cross-pr-conflicts` slice 3: only the fetch; runs queued already.                |
| #149        | skipped |      | Not needed: `open-pr` already updates the handoff first; fixes write no note.     |
| #150        | skipped |      | Not needed, as #146: rounds here are counted from comments, not read from a line. |
| #151        | adapted | #264 | `usage-handoff` AC-4 test. No outdated `jq` comment here: tests use the real one. |
| #152        | adapted | #263 | `grill-me` slice 2. A plan row alone still gets the interview.                    |
| #153        | skipped |      | Template-only: the `harness-eval-on-request` spec, which says it isn't ported.    |
| #154        | skipped |      | Template-only: `harness-eval` slice 3, and its spec says it isn't ported.         |
| #155        | skipped |      | Template-only: `harness-eval` slice 3, part 2, and its spec says it isn't ported. |
| #156        | skipped |      | Template-only: `harness-eval` AC-9's report; its spec says it isn't ported.       |
| #157        | adapted | #270 | pnpm 12 was here. Kept: caret ranges, `verifyDepsBeforeRun`, pnpm's own action.   |
| #158        | skipped |      | Template-only: `harness-eval-on-request`, and its spec says it isn't ported.      |
| #159        | skipped |      | Template-only: `harness-eval-on-request`, and its spec says it isn't ported.      |
| #160        | pending |      | Only the `fast-feedback` Slices table: no pnpm or Corepack leftovers were here.   |
