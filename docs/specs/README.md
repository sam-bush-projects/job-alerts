# Specs

Every feature starts here: **spec → tests → code**. A spec says what the feature must do in terms someone can check. Each acceptance criterion becomes at least one test.

## Workflow

1. Copy `_template.md` to `docs/specs/<feature-slug>.md` (kebab-case, e.g. `watch-check.md`) and add it to the index below.
2. Fill in the spec with `status: draft`. List anything undecided under **Open questions**. Don't guess at product behaviour.
3. A human reviews it and sets `status: approved`. **Don't implement a draft spec.**
4. Write tests from the acceptance criteria first. They should fail.
5. Implement until the tests pass and `pnpm check` is green.
6. Set `status: implemented`. If later work changes the behaviour, update the spec in the same PR.

Small fixes that don't change behaviour (refactors, typos, dependency bumps) need no spec.

## Writing acceptance criteria

- Number them `AC-1`, `AC-2`, … and never renumber. If you drop one, mark it `~~AC-4~~ (removed: reason)`.
- Write each one as **Given / When / Then** with a value you can observe: a count, a stored field, an HTTP status, an email sent or not sent.
- Avoid "fast", "reliable", "user-friendly" and similar words unless they come with a number.
- Cover failure paths, not just the happy path.
- Each criterion names the test file that proves it.

## Linking tests to criteria

Put the spec slug in the outer `describe` and the criterion ID at the start of the test name:

```ts
describe('watch-check', () => {
  it('AC-1: stores postings and sends no email on the first successful check', async () => {
    // ...
  });
});
```

Then `grep -rn "AC-1:" apps packages` finds the proof for any criterion. A criterion with no matching test is not done.

## Slice rules

- Every spec has a `## Slices` table after its criteria: `#`, `ACs`, `What ships`, `Est. core lines`. One slice is one PR.
- Each criterion (not struck through) is in exactly one slice. A slice names only criteria the spec has.
- Slice 1 is the **walking skeleton**: the thinnest path that touches every part the spec needs (for example schema, worker job and email in one thin path). Its `What ships` starts with `Walking skeleton:`.
- Judge a slice's shape first, with the size signs below. Line counts are the backstop. The numbers are in the `AGENTS.md` Limits table.
- **Target:** plan each slice to `Core lines per slice`. A built slice between the target and the cap ships, with the reason under the PR's Risks.
- **Cap:** over `Core lines per slice, hard cap`, stop: split the slice, unless the human approves it.
- **Criteria budget:** `Acceptance criteria per slice`. Over budget: split the slice.
- Core lines are additions plus deletions, without `pnpm-lock.yaml`, files under a `test-fixtures/` directory, and `packages/db/migrations/meta/` snapshots.
- `checkSpecSlices()` in `packages/harness/src/specs.ts` checks these rules in `pnpm check`. Specs written before slices are exempt by name (`LEGACY_UNSLICED`) until they are next changed.

### Size signs

Check every slice against these signs when you plan, build and review it. Split or merge a slice that shows one, or say in the plan or PR why it stays.

Too big:

- **Two intents:** the slice ships two behaviours with different rules (for example creating and pausing a watch). Check: its `What ships` needs "and" to join two things a user would ask for separately.
- **Wide context:** understanding the slice means reading unrelated areas. Check: it changes more than 4 source files outside tests and docs, or files in two unrelated areas. One behaviour's own path through `packages/db`, `apps/worker` and email is one area.
- **Generic helper inside the slice:** the slice builds a general utility that other slices would want. Check: move it to a domain module in `packages/shared` or `packages/db`, in its own slice.
- **Heavy test setup:** a test needs more than 3 fakes of external dependencies (Postgres, Redis, a career page, Resend) at once.

Too small:

- **Pass-through:** the slice only forwards to a shared module, with no rule or criterion of its own. Merge it into the slice that uses it.
- **Copied boilerplate:** the same validation or mapping is repeated across several small files. Group it.

## Status values

| Status        | Meaning                                                  |
| ------------- | -------------------------------------------------------- |
| `draft`       | Being written. May have open questions. Don't implement. |
| `approved`    | Reviewed by a human. Ready for tests and code.           |
| `implemented` | Every acceptance criterion has a passing test.           |
| `superseded`  | Replaced. Link the replacement at the top.               |

## Index

MVP specs, in rough build order. Write a spec just before you build the feature, not all at once.

| Spec                                                  | Phase       | Packages                  | Status                                                                         |
| ----------------------------------------------------- | ----------- | ------------------------- | ------------------------------------------------------------------------------ |
| [`fast-feedback`](fast-feedback.md)                   | Foundations | all                       | implemented                                                                    |
| [`test-pyramid`](test-pyramid.md)                     | Foundations | all                       | implemented                                                                    |
| [`subagents`](subagents.md)                           | Foundations | harness                   | implemented                                                                    |
| [`skills`](skills.md)                                 | Foundations | harness                   | implemented                                                                    |
| [`hooks`](hooks.md)                                   | Foundations | harness                   | implemented                                                                    |
| [`connected-tools`](connected-tools.md)               | Foundations | harness, db               | implemented                                                                    |
| [`pr-loop`](pr-loop.md)                               | Foundations | harness                   | implemented                                                                    |
| [`guardrails`](guardrails.md)                         | Foundations | harness, db               | implemented                                                                    |
| [`learning-loop`](learning-loop.md)                   | Foundations | retro, harness            | implemented                                                                    |
| [`retro-collect-accuracy`](retro-collect-accuracy.md) | Foundations | retro, harness            | implemented                                                                    |
| [`agent-commits`](agent-commits.md)                   | Foundations | retro, harness            | approved (AC-5 pending after merge)                                            |
| [`pre-push-review`](pre-push-review.md)               | Foundations | harness                   | approved (AC-10 pending after merge)                                           |
| [`merge-main-before-push`](merge-main-before-push.md) | Foundations | harness                   | approved (AC-5 pending after merge)                                            |
| [`cross-pr-conflicts`](cross-pr-conflicts.md)         | Foundations | harness                   | implemented                                                                    |
| [`conflict-autofix`](conflict-autofix.md)             | Foundations | harness                   | approved (slice 1 of 4 done)                                                   |
| [`context-budget`](context-budget.md)                 | Foundations | harness                   | implemented                                                                    |
| [`vertical-slices`](vertical-slices.md)               | Foundations | harness, retro            | approved                                                                       |
| [`slice-sizing`](slice-sizing.md)                     | Foundations | harness                   | implemented                                                                    |
| [`agent-queue`](agent-queue.md)                       | Foundations | harness                   | implemented                                                                    |
| [`model-selection`](model-selection.md)               | Foundations | harness                   | implemented                                                                    |
| [`session-per-slice`](session-per-slice.md)           | Foundations | harness                   | approved (AC-6 pending after merge)                                            |
| [`template-sync`](template-sync.md)                   | Foundations | harness                   | implemented                                                                    |
| [`review-assignment`](review-assignment.md)           | Foundations | harness                   | approved (AC-5 pending after merge)                                            |
| [`monorepo-bootstrap`](monorepo-bootstrap.md)         | Foundations | shared, db, worker        | implemented                                                                    |
| [`watch-check`](watch-check.md)                       | MVP         | worker, db                | implemented                                                                    |
| [`page-fetching`](page-fetching.md)                   | MVP         | worker, db                | implemented                                                                    |
| [`posting-extraction`](posting-extraction.md)         | MVP         | worker, shared            | implemented                                                                    |
| [`keyword-matching`](keyword-matching.md)             | MVP         | shared                    | implemented                                                                    |
| [`alert-email`](alert-email.md)                       | MVP         | worker, shared            | implemented                                                                    |
| [`auth-magic-link`](auth-magic-link.md)               | MVP         | api, worker, shared, db   | approved (all done but AC-18, manual)                                          |
| [`watch-management`](watch-management.md)             | MVP         | api, worker, shared       | approved (AC-1 to AC-22, AC-24 done; wired with auth-magic-link; AC-23 manual) |
| [`kubernetes-deploy`](kubernetes-deploy.md)           | MVP         | api, worker, db, harness  | implemented                                                                    |
| [`worker-egress`](worker-egress.md)                   | MVP         | worker, harness           | draft                                                                          |
| [`watch-dashboard`](watch-dashboard.md)               | MVP         | web, api, shared, harness | approved (slice 5 of 6 done)                                                   |
