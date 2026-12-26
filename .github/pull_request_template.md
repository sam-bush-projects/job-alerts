## What changed and why

<!-- Behaviour that changed and the reason. -->

## Spec

<!-- Path to the approved spec, e.g. `docs/specs/<slug>.md`. The reviewer reads this line. Then the slice this PR ships, from the spec's Slices table. -->

Spec: `docs/specs/<slug>.md`
Slice: <n> of <m>

## Acceptance criteria

| AC   | Test                          |
| ---- | ----------------------------- |
| AC-1 | `path/to/file.test.ts` (name) |

## Commands run

<!-- Exact commands and their results, including `pnpm check` and its exit code. -->

- `pnpm check` → <result>
- Refactor: <!-- <n> changes, nothing to change, undone (<reason>) or skipped (no source changed). Leave this line out if the PR didn't use implement-spec -->
- Reviewer (in session): <!-- pass, round <n> of 2. Only if every changed file is Markdown under docs/: not run: <reason> -->
- Security review: <!-- pass, not needed, or accepted by NAME: FINDING -->

## Migrations

<!-- New migration files (each needs human review), or "None". A human adds the `migration-reviewed` label after reading the SQL; agents never add it. -->

None

## Risks

<!-- The slice size from `pnpm slice:size`; if it is over target or shows a size sign, why the slice is one concern. Then unresolved risks, skipped checks and follow-ups, or "None". -->

- Slice size: <n> core lines
- Reviewer should-fix findings not fixed here, each with a reason or follow-up: <list, or None>
- Other risks: <list, or None>

## Reviewer checklist

<!-- The agent that opens the PR ticks each item it has checked itself, and leaves the rest empty with a short reason on the same line (`open-pr` step 3). For the human reviewer too. -->

- [ ] Commits are signed (GitHub shows Verified).
- [ ] No secrets, credentials or `.env` files in the diff.
- [ ] A human read any migration SQL before the `migration-reviewed` label was added.
- [ ] Docs (`AGENTS.md`, specs) are updated with the behaviour.

---

The agent that opened this PR queues it with `pnpm pr:queue` once every check has passed, unless `open-pr` step 6 stops it; then a human merges, or asks an agent to queue it. Agents never merge, approve or push to `main`, and never enable auto-merge any other way.
