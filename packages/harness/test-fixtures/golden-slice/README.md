# Golden slice fixtures

One project root per directory, for `checkGoldenSlice(root, agentsMd)` (`docs/specs/vertical-slices.md` AC-12). Each root has an `AGENTS.md` with a Limits table and a `## Golden slice` section, plus the files it lists. `good` passes; every other directory has exactly one problem:

- `missing-path`: the `test` path `src/domain.check.ts` does not exist.
- `missing-domain`: no line has the `domain` role.
- `no-skeleton`: the spec's slice 1 is not a walking skeleton.
- `no-import`: the handler does not import the domain module.

The test files are named `*.check.ts`, not `*.test.ts`, so Vitest does not run them.
